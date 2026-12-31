import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import { Construct } from 'constructs';

export interface SnowStudioWorkerStackProps extends cdk.StackProps {
  stage: 'preview' | 'production';
  bucketName: string;
  alertEmail?: string;
  githubRepo?: string;
  createGithubDeployRole?: boolean;
}

/**
 * Mirrors SNOW's worker architecture for Snow Studio:
 * - Amazon S3 (reuses existing encrypted bucket)
 * - AWS Lambda Worker (imports, metadata jobs, daily EventBridge cleanup)
 * - AWS Lambda Exporter (Docker image stored in Amazon ECR with FFmpeg)
 * - AWS Lambda SceneChecker (Docker image in isolated no-internet VPC)
 * - Amazon CloudWatch Logs & Alarms -> Amazon SNS AlertsTopic
 * - AWS IAM least-privilege roles + GitHub Actions OIDC deploy role (reusing existing provider)
 *
 * Intentionally excludes Amazon Bedrock permissions — generation uses Google AI Studio Free Tier.
 */
export class SnowStudioWorkerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SnowStudioWorkerStackProps) {
    super(scope, id, props);

    const bucket = s3.Bucket.fromBucketName(this, 'SnowStudioBucket', props.bucketName);

    // 1. SNS Alerts Topic for CloudWatch operational alarms
    const alertsTopic = new sns.Topic(this, 'AlertsTopic', {
      displayName: `Snow Studio Alerts (${props.stage})`,
    });
    if (props.alertEmail) {
      alertsTopic.addSubscription(new subscriptions.EmailSubscription(props.alertEmail));
    }

    // 2. Isolated VPC with NO internet access and NO NAT Gateway ($0 idle cost)
    const isolatedVpc = new ec2.Vpc(this, 'SceneCheckerVpc', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [
        {
          name: 'Isolated',
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          cidrMask: 24,
        },
      ],
    });

    const checkerSg = new ec2.SecurityGroup(this, 'SceneCheckerSg', {
      vpc: isolatedVpc,
      allowAllOutbound: false,
      description: 'Isolated no-egress security group for Snow Studio SceneChecker',
    });

    // 3. Explicit CloudWatch Log Groups (14-day retention)
    const workerLogs = new logs.LogGroup(this, 'WorkerLogGroup', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const exporterLogs = new logs.LogGroup(this, 'ExporterLogGroup', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const checkerLogs = new logs.LogGroup(this, 'SceneCheckerLogGroup', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // 4. Lambda: Worker (imports, AI helper jobs, daily S3 cleanup — NO Bedrock)
    const workerFn = new lambda.Function(this, 'Worker', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../lambda/worker')),
      memorySize: 512,
      timeout: cdk.Duration.seconds(120),
      logGroup: workerLogs,
      environment: {
        BUCKET_NAME: props.bucketName,
        STAGE: props.stage,
        AI_PROVIDER: 'gemini',
        BEDROCK_ENABLED: 'false',
        TEMP_TTL_DAYS: '7',
      },
    });
    bucket.grantReadWrite(workerFn);

    // Optional Polly + Transcribe read/write (only used when enabled at runtime)
    workerFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['polly:SynthesizeSpeech'],
        resources: ['*'],
      })
    );
    workerFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['transcribe:StartTranscriptionJob', 'transcribe:GetTranscriptionJob'],
        resources: ['*'],
      })
    );

    // 5. Lambda Container (ECR): Exporter (FFmpeg MP4 muxing & validation)
    const exporterFn = new lambda.DockerImageFunction(this, 'Exporter', {
      code: lambda.DockerImageCode.fromImageAsset(path.join(__dirname, '../docker/exporter')),
      memorySize: 2048,
      timeout: cdk.Duration.seconds(300),
      logGroup: exporterLogs,
      environment: {
        BUCKET_NAME: props.bucketName,
        STAGE: props.stage,
      },
    });
    bucket.grantReadWrite(exporterFn);

    // 6. Lambda Container (ECR): SceneChecker in isolated no-internet VPC
    const sceneCheckerFn = new lambda.DockerImageFunction(this, 'SceneChecker', {
      code: lambda.DockerImageCode.fromImageAsset(path.join(__dirname, '../docker/scene-checker')),
      memorySize: 1024,
      timeout: cdk.Duration.seconds(60),
      logGroup: checkerLogs,
      vpc: isolatedVpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [checkerSg],
      environment: {
        STAGE: props.stage,
      },
    });

    // 7. EventBridge: Daily cleanup of stale temporary files
    const dailyCleanupRule = new events.Rule(this, 'DailyCleanup', {
      schedule: events.Schedule.rate(cdk.Duration.days(1)),
      description: `Daily cleanup of expired temporary uploads/clips for Snow Studio (${props.stage})`,
    });
    dailyCleanupRule.addTarget(
      new targets.LambdaFunction(workerFn, {
        event: events.RuleTargetInput.fromObject({ action: 'cleanup' }),
      })
    );

    // 8. CloudWatch Alarms wired to SNS AlertsTopic
    const alarmConfigs: Array<{ id: string; fn: lambda.IFunction; desc: string }> = [
      { id: 'WorkerErrorsAlarm', fn: workerFn, desc: 'Snow Studio Worker Lambda errors' },
      { id: 'ExporterErrorsAlarm', fn: exporterFn, desc: 'Snow Studio Exporter Lambda errors' },
      {
        id: 'SceneCheckerErrorsAlarm',
        fn: sceneCheckerFn,
        desc: 'Snow Studio SceneChecker Lambda errors',
      },
    ];
    for (const cfg of alarmConfigs) {
      const alarm = new cloudwatch.Alarm(this, cfg.id, {
        metric: cfg.fn.metricErrors({ period: cdk.Duration.minutes(5) }),
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        alarmDescription: `${cfg.desc} (${props.stage})`,
      });
      alarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));
    }

    const workerNearTimeoutAlarm = new cloudwatch.Alarm(this, 'WorkerNearTimeoutAlarm', {
      metric: workerFn.metricDuration({
        period: cdk.Duration.minutes(5),
        statistic: 'Maximum',
      }),
      threshold: 100_000,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      alarmDescription: `Snow Studio Worker approaching 120s timeout (${props.stage})`,
    });
    workerNearTimeoutAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));

    // 9. Optional GitHub Actions OIDC deploy role (reuses existing account OIDC provider!)
    if (props.createGithubDeployRole && props.githubRepo) {
      const oidcProvider = iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
        this,
        'ExistingGitHubOidc',
        `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`
      );

      const deployRole = new iam.Role(this, 'GithubActionsDeployRole', {
        roleName: 'SnowStudioGithubActionsDeployRole',
        assumedBy: new iam.FederatedPrincipal(
          oidcProvider.openIdConnectProviderArn,
          {
            StringEquals: {
              'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
            },
            StringLike: {
              'token.actions.githubusercontent.com:sub': `repo:${props.githubRepo}:*`,
            },
          },
          'sts:AssumeRoleWithWebIdentity'
        ),
        description:
          'Keyless GitHub Actions OIDC role for deploying Snow Studio Amplify Gen 3 app (no stored keys).',
      });

      deployRole.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: ['amplifygen3:*', 'sts:GetCallerIdentity'],
          resources: ['*'],
        })
      );

      new cdk.CfnOutput(this, 'GithubDeployRoleArn', {
        value: deployRole.roleArn,
        description: 'Set as GitHub Actions secret AWS_DEPLOY_ROLE_ARN',
      });
    }

    new cdk.CfnOutput(this, 'AlertsTopicArn', { value: alertsTopic.topicArn });
    new cdk.CfnOutput(this, 'WorkerFunctionName', { value: workerFn.functionName });
    new cdk.CfnOutput(this, 'ExporterFunctionName', { value: exporterFn.functionName });
    new cdk.CfnOutput(this, 'SceneCheckerFunctionName', { value: sceneCheckerFn.functionName });
    new cdk.CfnOutput(this, 'SceneCheckerVpcId', { value: isolatedVpc.vpcId });
  }
}
