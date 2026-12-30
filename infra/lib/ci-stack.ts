import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

// What lets GitHub Actions deploy the worker stacks, so a deploy does not need Docker on a developer's PC (the exporter and the scene checker are
// container images, and GitHub's runners have Docker). GitHub proves who it is with a short-lived OIDC token; no key is stored anywhere.
//
//   - The role can only be assumed by workflows of THIS repository (matched by name, and by owner and repository id) running on the `utsav` or `main` branch.
//   - It can do one thing: assume the CDK bootstrap roles of this account (cdk-hnb659fds-*), which hold the real deploy rights, and read the
//     skill packs from the inputs bucket (they are not in git, see .gitignore, and the worker package needs them).
export interface CiStackProps extends StackProps {
  repository: string; // "owner/name"
  /** GitHub puts the numeric ids of the owner and the repository in the token's subject (repo:owner@id/name@id:ref:...). Pinning them also stops a renamed or re-created repository from taking over the role. */
  ownerId: string;
  repositoryId: string;
  branches: string[];
}

export class CiStack extends Stack {
  constructor(scope: Construct, id: string, props: CiStackProps) {
    super(scope, id, props);
    const provider = new iam.OpenIdConnectProvider(this, "GithubOidc", { url: "https://token.actions.githubusercontent.com", clientIds: ["sts.amazonaws.com"] });
    const inputs = new s3.Bucket(this, "BuildInputs", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const role = new iam.Role(this, "GithubDeployRole", {
      roleName: "SnowGithubDeploy",
      description: "GitHub Actions deploys the SNOW worker stacks (assumes the CDK bootstrap roles only)",
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        StringLike: { "token.actions.githubusercontent.com:sub": props.branches.flatMap((branch) => { const [owner, name] = props.repository.split("/"); return [`repo:${props.repository}:ref:refs/heads/${branch}`, `repo:${owner}@${props.ownerId}/${name}@${props.repositoryId}:ref:refs/heads/${branch}`]; }) },
      }),
    });
    role.addToPolicy(new iam.PolicyStatement({ actions: ["sts:AssumeRole"], resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`] }));
    inputs.grantRead(role);
    new CfnOutput(this, "RoleArn", { value: role.roleArn });
    new CfnOutput(this, "InputsBucket", { value: inputs.bucketName });
  }
}