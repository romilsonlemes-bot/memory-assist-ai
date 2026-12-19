# Provision AWS and release Memory Assist

Use this guide with [the stack](stack.yml), [release workflow](../../.github/workflows/quality.yml) and [live validation checklist](LIVE-VALIDATION.md). The steps below are instructions for an authorized operator. They do not describe a completed deployment.

**Plan exposure first.** This deployment serves a public site with open registration as soon as Caddy gets a certificate. There is no staging switch, invitation gate or load balancer. Use a separate staging account or isolated stack, hostname, secret, mail identity and synthetic records for rehearsal. The workflow targets one GitHub environment named `production`. If staging needs separate access controls, use a separate repository and matching OIDC trust, or review and adapt the environment and template together. Never point rehearsal at a live database.

## 1. Prepare the release

- [ ] Assign an operator, reviewer, DNS administrator, recovery key holder and alert recipient. Agree on downtime, backup retention, recovery objectives and who can halt the release.
- [ ] Review the cost of a continuously running t3.large, 48 GiB gp3 disk, public IPv4, storage, transfer, SMTP, secrets and monitoring. Configure a budget alert. The host, database and proxy share one failure domain.
- [ ] Review and commit the Phase 5 files, including the workflow, executable scripts, Docker files, application, database changes and lockfile. Merge the approved revision to `main` after CI passes. GitHub must have the workflow on its default branch for manual dispatch. Only tracked files in the selected commit's `memory-assist/` tree ship.
- [ ] Use Bash on a trusted workstation with AWS CLI v2, Git, jq, curl, dig, GnuPG, OpenSSL and the Session Manager plugin, or use the AWS console for host sessions. Use temporary AWS credentials. The provisioning principal needs authority to manage the resources in the template, including IAM role creation and passing the instance role, SSM parameter reads and CloudFormation change sets. The release role cannot provision the stack. Arrange separate operator access for SSM, SNS, CloudWatch, S3 backup reads and recovery.
- [ ] Pick one commercial AWS region. Check instance availability and quotas for EC2, Elastic IPs and the encrypted volume. Verify the account allows public endpoints and the selected region meets your data residency requirements.

Run workstation commands from `memory-assist/` in the same shell. Replace all example values. The DNS name must be a lowercase hostname without a scheme, path, port or trailing dot. Keep the repository slug's actual case.

```bash
export AWS_PROFILE=memory-operator
export AWS_REGION=us-east-1
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""
STACK=memory-assist
VPC_ID=vpc-REPLACE
SUBNET_ID=subnet-REPLACE
DOMAIN=memory.example.org
ALERT_EMAIL=operations@example.org
GITHUB_REPOSITORY=romilsonlemes-bot/memory-assist-ai
SECRET_NAME=memory-assist/production
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
aws sts get-caller-identity
git fetch origin main
git rev-parse origin/main
git ls-tree -r origin/main -- ../.github/workflows/quality.yml aws/ scripts/
```

Confirm the intended account, principal and commit. The release, deploy and backup scripts need executable Git mode `100755`. Stop on any unexpected identity or missing file.

## 2. Network, mail and GitHub prerequisites

**Networking.** Supply an existing VPC and subnet. If creating them, use VPC console → Create VPC → VPC and more. Select a VPC with DNS resolution, a public subnet and an attached internet gateway. Enable automatic public IPv4 assignment under the subnet's settings. Check the effective route table including the VPC main table if there is no explicit association.

```bash
aws ec2 describe-subnets --subnet-ids "$SUBNET_ID" \
  --query 'Subnets[0].[VpcId,AvailabilityZone,MapPublicIpOnLaunch,AvailableIpAddressCount]'
aws ec2 describe-vpc-attribute --vpc-id "$VPC_ID" --attribute enableDnsSupport
aws ec2 describe-route-tables --filters "Name=vpc-id,Values=$VPC_ID" \
  --query 'RouteTables[].[RouteTableId,Associations,Routes]'
```

Check that the VPC matches, IPv4 auto-assignment and DNS work, and `0.0.0.0/0` routes through an active internet gateway. The bootstrap needs outbound connectivity before the Elastic IP is associated. Network ACLs must permit return traffic, inbound TCP 80/443, DNS, HTTPS to AWS, certificate services, package and container registries and GitHub, and outbound SMTP 587 or 465. Leave SSH, PostgreSQL and Next.js ports private.

**Mail.** Use a dedicated TLS-capable SMTP service. For SES, select the same region, create a verified domain or sender identity, publish its requested DNS records and wait for verification. Create [regional SMTP credentials](https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html), record the region's SMTP endpoint and use a verified sender. Verify test recipients while sandboxed and [request production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) before opening registration to other addresses. Confirm quotas and bounce handling. SMTP credentials differ from AWS access keys. The SNS alert subscription is separate.

**GitHub trust.** In IAM → Identity providers, reuse or create the OpenID Connect provider `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`. Check it exists before creating the stack.

```bash
aws iam get-open-id-connect-provider \
  --open-id-connect-provider-arn "arn:aws:iam::$ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com" \
  --query ClientIDList
```

In GitHub → Settings → Environments create `production`. Limit deployments to `main`, require an independent reviewer and protect changes to the workflow and deployment scripts. Check that your plan supports the protection rules. The [OIDC subject](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) must equal `repo:OWNER/REPO:environment:production`. The role can run commands as root on the stack host. Do not store long-lived AWS keys in GitHub.

## 3. Create backup and mail configuration

On an offline-capable recovery machine, use `gpg --full-generate-key` to create a dedicated passphrase-protected key with encryption capability. Record its full fingerprint, expiry and rotation owner. Escrow the private key and passphrase separately. On that machine, verify round-trip decryption before transferring only the armored public key to the operator.

```bash
gpg --list-secret-keys --with-subkey-fingerprint
FINGERPRINT=REPLACE_WITH_FULL_PRIMARY_FINGERPRINT
printf 'recovery-check\n' | gpg --encrypt --recipient "$FINGERPRINT" | gpg --decrypt
gpg --armor --export "$FINGERPRINT" > memory-backup-public.asc
```

On the workstation verify the transferred fingerprint out of band using `gpg --show-keys --fingerprint memory-backup-public.asc`. Set `FINGERPRINT` here too. Use the default Secrets Manager encryption key for the region. The host policy grants access to one exact secret ARN. A custom KMS key would require additional permissions.

The following Bash example creates a **new** [Secrets Manager secret](https://docs.aws.amazon.com/cli/latest/reference/secretsmanager/create-secret.html) with independent database passwords. Use an encrypted workstation and a private temporary directory. Enter values without shell tracing, never paste secrets into tickets or commit them. The database volume retains its original administrator password across deployments. For an existing stack, reuse its existing secret and skip creation.

```bash
FINGERPRINT=REPLACE_WITH_FULL_PRIMARY_FINGERPRINT
SMTP_HOST=email-smtp.us-east-1.amazonaws.com
SMTP_PORT=587
MAIL_FROM=verified-sender@example.org
create_memory_secret() (
  set -euo pipefail
  set +x
  umask 077
  tmp=$(mktemp -d)
  trap 'rm -f "$tmp/secret.json"; rmdir "$tmp"' EXIT
  read -r -s -p 'SMTP username: ' SMTP_USER; echo
  read -r -s -p 'SMTP password: ' SMTP_PASSWORD; echo
  export SMTP_USER SMTP_PASSWORD
  export ADMIN_DB_PASSWORD=$(openssl rand -hex 32)
  export APP_DB_PASSWORD=$(openssl rand -hex 32)
  jq -n --rawfile publicKey memory-backup-public.asc --arg recipient "$FINGERPRINT" \
    --arg host "$SMTP_HOST" --arg port "$SMTP_PORT" --arg sender "$MAIL_FROM" \
    '{ADMIN_DB_PASSWORD:env.ADMIN_DB_PASSWORD,APP_DB_PASSWORD:env.APP_DB_PASSWORD,
      SMTP_USER:env.SMTP_USER,SMTP_PASSWORD:env.SMTP_PASSWORD,SMTP_HOST:$host,
      SMTP_PORT:$port,MAIL_FROM:$sender,BACKUP_RECIPIENT:$recipient,
      BACKUP_PUBLIC_KEY:$publicKey}' > "$tmp/secret.json"
  jq -e 'all(.[]; type=="string" and length>0)' "$tmp/secret.json" >/dev/null
  aws secretsmanager create-secret --name "$SECRET_NAME" \
    --secret-string "file://$tmp/secret.json" --query ARN --output text
)
create_memory_secret
```

Retrieve metadata only. Confirm that the ARN matches the chosen account and region. The current template's secret-name pattern allows letters, digits, underscore, slash and hyphen.

```bash
SECRET_ARN=$(aws secretsmanager describe-secret --secret-id "$SECRET_NAME" --query ARN --output text)
printf '%s\n' "$SECRET_ARN"
```

## 4. Review and provision CloudFormation

Run `cfn-lint aws/stack.yml` locally if installed. The [AWS CLI deploy command](https://docs.aws.amazon.com/cli/latest/reference/cloudformation/deploy.html) below creates a change set for review. It leaves a new stack in review until execution. Use a distinct stack name for a new environment.

```bash
aws cloudformation validate-template --template-body file://aws/stack.yml
aws cloudformation deploy --stack-name "$STACK" --template-file aws/stack.yml \
  --no-execute-changeset --capabilities CAPABILITY_IAM --parameter-overrides \
  Vpc="$VPC_ID" PublicSubnet="$SUBNET_ID" Domain="$DOMAIN" SecretArn="$SECRET_ARN" \
  AlertEmail="$ALERT_EMAIL" Repository="$GITHUB_REPOSITORY"
aws cloudformation list-change-sets --stack-name "$STACK" \
  --query 'Summaries[].[ChangeSetName,CreationTime,Status]' --output table
CHANGE_SET=REPLACE_WITH_REVIEWED_NAME
aws cloudformation describe-change-set --stack-name "$STACK" --change-set-name "$CHANGE_SET" \
  --query 'Changes[].ResourceChange.[Action,LogicalResourceId,Replacement]' --output table
```

Inspect the full change set in the console, including the IAM trust, selected AMI, security group and retained resources. The default AMI parameter resolves the latest AL2023 image. For updates, stop on unexpected host replacement. Back up, test recovery and plan data migration first. Updating user data on an existing host may leave the first-boot configuration unchanged. Verify host settings separately.

**Billable step.** Execute only the reviewed change set. For an update, substitute `stack-update-complete` for the creation waiter. If no changes were proposed, skip execution.

```bash
aws cloudformation execute-change-set --stack-name "$STACK" --change-set-name "$CHANGE_SET"
aws cloudformation wait stack-create-complete --stack-name "$STACK"
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs' --output table
stack_output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}
IPV4=$(stack_output IPv4)
INSTANCE_ID=$(stack_output InstanceId)
BUCKET=$(stack_output ReleaseBucket)
DEPLOY_ROLE=$(stack_output DeployRoleArn)
```

If creation fails, inspect **CloudFormation → Events** and the first failed resource. Inventory retained resources before retrying. A successful stack does not mean the host finished installing Docker or the app has been released.

## 5. Prepare DNS, notifications and the host

1. In the authoritative DNS zone create a plain A record for `$DOMAIN` to `$IPV4`. Start with a short TTL such as 300 seconds. Resolve conflicting records and stale AAAA records. If CAA is restricted, ensure the certificate issuer Caddy uses is permitted. Leave ports 80/443 reachable for validation and renewal.
2. Open the SNS subscription confirmation email sent to `$ALERT_EMAIL` and confirm it. Verify the subscription has an ARN in SNS. The alarms may start in ALARM before the first metrics arrive.
3. On the workstation verify DNS, EC2 and Systems Manager. Expect the exact Elastic IP and an Online managed instance.

```bash
dig +short A "$DOMAIN"
dig +short AAAA "$DOMAIN"
aws ec2 wait instance-status-ok --instance-ids "$INSTANCE_ID"
aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$INSTANCE_ID" \
  --query 'InstanceInformationList[].[InstanceId,PingStatus]'
aws ssm start-session --target "$INSTANCE_ID"
```

In the [Session Manager shell](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html) run these host checks. No SSH key is needed.

```bash
sudo -i
cloud-init status --wait
systemctl is-active amazon-ssm-agent docker
docker compose version
command -v aws jq curl tar gpg sha256sum
test -s /etc/memory-assist/host.env
df -h / /var/lib/docker
```

Check for successful cloud-init, two active services, the Compose plugin, all binaries and adequate free space. If blocked, inspect `/var/log/cloud-init-output.log` privately, verify routing, the instance profile and access to AWS, GitHub and package registries. Resolve bootstrap failures before dispatch. Exit the root and SSM shells.

## 6. Release the reviewed application

Create these **environment variables** under GitHub → Settings → Environments → production. Use the evaluated values from the workstation shell.

| GitHub variable | Value |
| --- | --- |
| AWS_REGION | Region used by the stack |
| AWS_DEPLOY_ROLE | DeployRoleArn output |
| AWS_RELEASE_BUCKET | ReleaseBucket output |
| AWS_INSTANCE_ID | InstanceId output |

1. Verify the selected main SHA and environment. Open **Actions → Quality and release → Run workflow**, choose `main`, check **deploy**, and run. Pushes, PRs and an unchecked dispatch only run CI.
2. Review the test job's database initialization, lint, production build, mail and load checks, Chromium coverage, image build and Caddy validation. Approve the production environment only for the reviewed revision.
3. The [release script](release.sh) archives the commit, uploads to S3 and prints an SSM command ID. Record it and the GitHub run URL. The [host installer](install.sh) fetches the secret, imports the public key, builds locally and runs migrations without demo data. It checks HTTPS before activating the current symlink and systemd timers. The first health probe and encrypted backup also run during install.
4. A failure after Compose starts may leave the new app serving. Verify the actual revision and container state before retrying. There is no automatic rollback. Check the command status from the workstation without printing the command payload or secrets.

```bash
COMMAND_ID=REPLACE_WITH_SSM_COMMAND_ID
aws ssm get-command-invocation --command-id "$COMMAND_ID" --instance-id "$INSTANCE_ID" \
  --query '[Status,ResponseCode,ExecutionElapsedTime]'
```

Expect `Success` and response code 0. Continue immediately to [live validation](LIVE-VALIDATION.md). Do not declare success from the workflow result alone.
