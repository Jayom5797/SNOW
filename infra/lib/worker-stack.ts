import * as path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Size, Stack, type StackProps, Tags } from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecrAssets from "aws-cdk-lib/aws-ecr-assets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as destinations from "aws-cdk-lib/aws-lambda-destinations";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3n from "aws-cdk-lib/aws-s3-notifications";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";

export interface WorkerStackProps extends StackProps {
  /** "preview" or "production". Used in names and tags. */
  environmentName: string;
  /** The Amplify backend this worker writes to, for example https://<branch>--snow.backend.amplify.app */
  backendUrl: string;
  /** ARN of that backend's branch. The worker may only call this backend. */
  backendBranchArn: string;
  /** Receives failure alerts. SNS sends a confirmation message this address must accept. */
  alertEmail: string;
  /** Preview data can be thrown away with the stack. Production must keep it. */
  disposable: boolean;
  /** Sites whose pages upload and play recordings straight from this bucket (browser CORS). */
  allowedOrigins: string[];
  /** This environment's own site. The video exporter opens its public tour pages (/t/<link>) here to draw them. */
  siteUrl: string;
}

// Long-running work for SNOW: imports, analysis, transcription and agent runs.
// Amplify server code stops after 60 seconds, so those jobs run here instead. The app
// writes jobs/<id>.json to the bucket, S3 calls the worker, and the worker writes
// results/<id>.json and updates the database through the signed Data API.
export class WorkerStack extends Stack {
  constructor(scope: Construct, id: string, props: WorkerStackProps) {
    super(scope, id, props);
    Tags.of(this).add("app", "snow");
    Tags.of(this).add("environment", props.environmentName);

    const bucket = new s3.Bucket(this, "DataBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: props.disposable ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
      autoDeleteObjects: props.disposable,
      // Recordings go from the browser straight to the bucket on a short-lived signed address, and
      // play back from one. The browser only needs PUT, GET and HEAD from our own sites.
      cors: [{ allowedOrigins: props.allowedOrigins, allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET, s3.HttpMethods.HEAD], allowedHeaders: ["*"], exposedHeaders: ["ETag"], maxAge: 3000 }],
      lifecycleRules: [
        // Job and result files are only needed while a job runs and while the page reads it.
        { id: "expire-job-files", prefix: "jobs/", expiration: Duration.days(7) },
        { id: "expire-result-files", prefix: "results/", expiration: Duration.days(30) },
        // A made video is a download, not an archive: the page says it is kept for 7 days. Export job files are only a trigger.
        { id: "expire-exported-videos", prefix: "exports/", expiration: Duration.days(7) },
        { id: "expire-export-job-files", prefix: "export-jobs/", expiration: Duration.days(7) },
        // Preview holds test imports only. Production keeps imported code for as long as the owner does.
        ...(props.disposable ? [{ id: "expire-preview-snapshots", prefix: "snapshots/", expiration: Duration.days(30) }] : []),
        // A finished video can be made again from the tour, so the files are not kept for ever.
        { id: "expire-exports", prefix: "exports/", expiration: Duration.days(14) },
        { id: "abort-stale-uploads", abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
    });

    const alerts = new sns.Topic(this, "AlertsTopic", { displayName: `SNOW ${props.environmentName} alerts` });
    alerts.addSubscription(new subscriptions.EmailSubscription(props.alertEmail));

    // The package is built by ../worker/scripts/build.mjs (cdk.json runs it before synth).
    const worker = new lambda.Function(this, "Worker", {
      code: lambda.Code.fromAsset(path.join(import.meta.dirname, "../../worker/dist")),
      handler: "lambda.handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 1536,
      timeout: Duration.minutes(15),
      logGroup: new logs.LogGroup(this, "WorkerLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: props.disposable ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
      }),
      environment: {
        BACKEND_URL: props.backendUrl,
        BUCKET_NAME: bucket.bucketName,
        ENVIRONMENT_NAME: props.environmentName,
        // Where the parser finds its .wasm files inside the Lambda package.
        CT_WASM_DIR: "/var/task",
        // The agents use Amazon's own Bedrock models only (Amazon Nova Pro through the US inference profile, see the policy below).
        // Amazon models are billed by AWS directly, so the account's promotional credits apply to them.
        AGENT_MODEL_ID: "us.amazon.nova-pro-v1:0",
        STORYBOARD_MODEL_ID: "us.amazon.nova-pro-v1:0",
      },
      // A failed run is retried once by Lambda; S3 events are delivered asynchronously.
      retryAttempts: 1,
      onFailure: new destinations.SnsDestination(alerts),
    });
    bucket.grantReadWrite(worker);
    // Once a day the worker deletes recordings, voices and pictures whose rows are gone (a deleted tour or account): worker/src/cleanup.js.
    new events.Rule(this, "DailyCleanup", {
      description: "Delete stored files that no longer belong to a tour or an account",
      schedule: events.Schedule.rate(Duration.days(1)),
      targets: [new targets.LambdaFunction(worker, { event: events.RuleTargetInput.fromObject({ cleanup: true }), retryAttempts: 0 })],
    });
    // Signing a Data API call as service_role needs this permission, on this backend only.
    worker.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["amplifygen3:Connect"], resources: [props.backendBranchArn] }),
    );

    // Turning a scene recording into text uses Amazon Transcribe's synchronous API. The action
    // has no resource to name, so it is allowed on "*". It reads the audio from this bucket with
    // the worker's own S3 access (granted above).
    worker.addToRolePolicy(new iam.PolicyStatement({ actions: ["transcribe:TranscribeAudio"], resources: ["*"] }));
    // A made voice uses Amazon Polly's SynthesizeSpeech (speech and speech marks). It has no resource to name, so it is allowed on
    // "*", and nothing else in Polly is allowed. The voice ids the worker accepts are a fixed list in shared/voices.js.
    worker.addToRolePolicy(new iam.PolicyStatement({ actions: ["polly:SynthesizeSpeech"], resources: ["*"] }));
    // The agents call Amazon Nova Pro through Bedrock's Converse API. The model id is the US
    // cross-region inference profile, so the worker needs InvokeModel on that profile and on the
    // model in each Region the profile can route to. Nothing else in Bedrock is allowed.
    worker.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.amazon.nova-pro-v1:0`,
          "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-pro-v1:0",
          "arn:aws:bedrock:us-east-2::foundation-model/amazon.nova-pro-v1:0",
          "arn:aws:bedrock:us-west-2::foundation-model/amazon.nova-pro-v1:0",
          // Amazon Nova 2 Lite, the cheaper model the agent fixes on the work branch are tested with.
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.amazon.nova-2-lite-v1:0`,
          "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-lite-v1:0",
          "arn:aws:bedrock:us-east-2::foundation-model/amazon.nova-2-lite-v1:0",
          "arn:aws:bedrock:us-west-2::foundation-model/amazon.nova-2-lite-v1:0",
        ],
      }),
    );
    // The worker starts when the app writes a job file. It never reacts to its own results.
    bucket.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.LambdaDestination(worker), {
      prefix: "jobs/",
      suffix: ".json",
    });

    // The video exporter: a container image with Chromium and Remotion (../../exporter, ../../video). It reads the published tour from the
    // database and draws it with the same components as the studio's Player, frame by frame, into one MP4 (exports/<owner>/<id>.mp4). It is a
    // separate function from the worker: it needs 10 times the memory, a different image, and a retry would redraw the whole video.
    // x86_64 because Chromium for Lambda and the static ffmpeg are built for it, and so the image builds natively on a Windows machine.
    const exporter = new lambda.DockerImageFunction(this, "Exporter", {
      // The build context is the repository root (see .dockerignore): the image also builds the video package (../../video) with its shared files.
      code: lambda.DockerImageCode.fromImageAsset(path.join(import.meta.dirname, "../.."), { file: "exporter/Dockerfile", platform: ecrAssets.Platform.LINUX_AMD64 }),
      architecture: lambda.Architecture.X86_64,
      // This account allows at most 3008 MB per function (Lambda refused 6144 on 2026-12-14: "must have value less than or equal to 3008").
      memorySize: 3008,
      ephemeralStorageSize: Size.gibibytes(4),
      timeout: Duration.minutes(15),
      logGroup: new logs.LogGroup(this, "ExporterLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: props.disposable ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
      }),
      environment: {
        BACKEND_URL: props.backendUrl,
        BUCKET_NAME: bucket.bucketName,
        ENVIRONMENT_NAME: props.environmentName,
        SITE_URL: props.siteUrl,
        // Browser tabs drawing frames at once, within the 3008 MB cap. Watch "Max Memory Used" in the logs before raising it.
        EXPORT_WORKERS: "2",
        // remotion: draw with the video package. auto: the same, and if that breaks for a reason of ours, draw the public page instead.
        EXPORT_ENGINE: "auto",
      },
      retryAttempts: 0,
      onFailure: new destinations.SnsDestination(alerts),
    });
    bucket.grantReadWrite(exporter);
    exporter.addToRolePolicy(new iam.PolicyStatement({ actions: ["amplifygen3:Connect"], resources: [props.backendBranchArn] }));
    bucket.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.LambdaDestination(exporter), {
      prefix: "export-jobs/",
      suffix: ".json",
    });
    const exportErrors = new cloudwatch.Alarm(this, "ExporterErrorsAlarm", {
      alarmDescription: "The SNOW video exporter threw an error or ran out of time.",
      metric: exporter.metricErrors({ period: Duration.minutes(5), statistic: "Sum" }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    exportErrors.addAlarmAction(new cwActions.SnsAction(alerts));
    // The scene checker (task 50): the worker sends it the TSX file a model wrote as a scene, and it compiles the file, draws it in a
    // browser and answers with what is wrong with the layout. The scene is untrusted code, so this function is built to hold nothing:
    //   - it is the exporter's image with a different command (no second image is stored);
    //   - it has no database access, no bucket access and no secrets: its role can only write its own logs;
    //   - it runs in a VPC with no internet route at all (no NAT gateway, no endpoints), so code that got out of the browser's own limits
    //     (exporter/src/check-scene.mjs, SceneHost.tsx) still has nowhere to send anything;
    //   - only the worker may call it.
    const checkerVpc = new ec2.Vpc(this, "CheckerVpc", {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [{ name: "isolated", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 28 }],
    });
    const checkerSecurityGroup = new ec2.SecurityGroup(this, "CheckerSecurityGroup", { vpc: checkerVpc, description: "Scene checker: no traffic in or out", allowAllOutbound: false });
    const checker = new lambda.DockerImageFunction(this, "SceneChecker", {
      code: lambda.DockerImageCode.fromImageAsset(path.join(import.meta.dirname, "../.."), { file: "exporter/Dockerfile", platform: ecrAssets.Platform.LINUX_AMD64, cmd: ["src/check-lambda.handler"] }),
      architecture: lambda.Architecture.X86_64,
      memorySize: 2048,
      ephemeralStorageSize: Size.gibibytes(1),
      timeout: Duration.minutes(3),
      vpc: checkerVpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [checkerSecurityGroup],
      logGroup: new logs.LogGroup(this, "SceneCheckerLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: props.disposable ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN,
      }),
      // Nothing to configure: it needs no address, no bucket and no model. The bundle is inside the image.
      retryAttempts: 0,
    });
    checker.grantInvoke(worker);
    worker.addEnvironment("SCENE_CHECKER_FUNCTION", checker.functionName);
    // The scene writer uses Kimi K3.1 (Moonshot AI) through Bedrock. It is not sold through the AWS Marketplace, so the account's promotional
    // credits cover it (checked in Cost Explorer for the open models on 2026-12-21). The model id is the US cross-region inference profile, so
    // the worker needs InvokeModel on that profile and on the model in each Region the profile can route to. Nothing else is added.
    worker.addEnvironment("SCENE_CODE_MODEL_ID", "us.moonshotai.kimi-k3.1");
    worker.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.moonshotai.kimi-k3.1`,
          "arn:aws:bedrock:us-east-1::foundation-model/moonshotai.kimi-k3.1",
          "arn:aws:bedrock:us-east-2::foundation-model/moonshotai.kimi-k3.1",
          "arn:aws:bedrock:us-west-2::foundation-model/moonshotai.kimi-k3.1",
        ],
      }),
    );
    const checkerErrors = new cloudwatch.Alarm(this, "SceneCheckerErrorsAlarm", {
      alarmDescription: "The SNOW scene checker threw an error or ran out of time.",
      metric: checker.metricErrors({ period: Duration.minutes(5), statistic: "Sum" }),
      threshold: 3,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    checkerErrors.addAlarmAction(new cwActions.SnsAction(alerts));    const errors = new cloudwatch.Alarm(this, "WorkerErrorsAlarm", {
      alarmDescription: "The SNOW worker threw an error.",
      metric: worker.metricErrors({ period: Duration.minutes(5), statistic: "Sum" }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    errors.addAlarmAction(new cwActions.SnsAction(alerts));

    const slow = new cloudwatch.Alarm(this, "WorkerNearTimeoutAlarm", {
      alarmDescription: "A worker run took more than 13 of its 15 minutes.",
      metric: worker.metricDuration({ period: Duration.minutes(5), statistic: "Maximum" }),
      threshold: Duration.minutes(13).toMilliseconds(),
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    slow.addAlarmAction(new cwActions.SnsAction(alerts));

    new CfnOutput(this, "BucketName", { value: bucket.bucketName });
    new CfnOutput(this, "WorkerFunctionName", { value: worker.functionName });
    new CfnOutput(this, "ExporterFunctionName", { value: exporter.functionName });
    new CfnOutput(this, "SceneCheckerFunctionName", { value: checker.functionName });
    new CfnOutput(this, "AlertsTopicArn", { value: alerts.topicArn });
  }
}
