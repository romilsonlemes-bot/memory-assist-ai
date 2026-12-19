#!/usr/bin/env bash
set -euo pipefail
: "${BUCKET:?}" "${INSTANCE_ID:?}" "${GITHUB_SHA:?}"
[[ "$BUCKET" =~ ^[a-z0-9-]+$ && "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]] || exit 2
file=$(mktemp)
trap 'rm -f "$file"' EXIT
git archive --format=tar.gz "$GITHUB_SHA:memory-assist" > "$file"
hash=$(sha256sum "$file" | cut -d ' ' -f1)
aws s3 cp "$file" "s3://$BUCKET/releases/$GITHUB_SHA.tgz" --only-show-errors
commands=$(cat <<SCRIPT
set -eu
cloud-init status --wait
install -d -m 700 /opt/memory
release=\$(mktemp -d /opt/memory/$GITHUB_SHA.XXXXXX)
cd "\$release"
aws s3 cp s3://$BUCKET/releases/$GITHUB_SHA.tgz app.tgz --only-show-errors
echo "$hash  app.tgz" | sha256sum -c -
tar -xzf app.tgz
bash aws/install.sh
SCRIPT
)
params=$(jq -n --arg script "$commands" '{commands:[$script],executionTimeout:["1500"]}')
id=$(aws ssm send-command --instance-ids "$INSTANCE_ID" --document-name AWS-RunShellScript \
  --parameters "$params" --query Command.CommandId --output text)
echo "SSM command $id"
for attempt in {1..160}; do
  sleep 10
  state=$(aws ssm get-command-invocation --command-id "$id" --instance-id "$INSTANCE_ID" \
    --query Status --output text)
  case "$state" in
    Success) exit 0 ;;
    InProgress|Pending|Delayed) ;;
    *) echo "Deployment status $state"; exit 1 ;;
  esac
done
exit 1
