# Deployment Runbook — AI Clinical Scribe Platform

End-to-end deploy of the infrastructure in this directory plus the steps that are
deliberately kept out of Terraform (secret population, certbot, DB extension/seed,
app build). Follow the phases in order. Commands assume bash/zsh on your laptop;
EC2 commands run on the instance.

**Conventions**
- `$PROJECT` defaults to `scribe`.
- All `terraform` commands run from `infra/`.
- Replace `scribe.example.com` with your real domain everywhere.
- The app reads secrets at runtime from Secrets Manager via the instance role —
  never via `.env` files. Keep it that way.

---

## Prerequisites

- Terraform >= 1.5, AWS CLI v2, `openssl`, `curl`, `psql` (postgres 16 client) locally.
- AWS credentials configured (`aws sts get-caller-identity` succeeds) with rights
  to create VPC/EC2/RDS/IAM/Secrets Manager resources.
- A domain you control DNS for (to point an A record at the EIP).
- The Session Manager plugin for the AWS CLI (for `aws ssm start-session`).

---

## Phase A — terraform init / plan / apply

Export the inputs that must NOT live in files. `db_password` is sensitive and
sourced only from the environment; `admin_ip_cidr` is derived from your current IP.

```bash
cd infra/

# Strong DB master password, env-only (never written to disk).
export TF_VAR_db_password="$(openssl rand -base64 24)"

# Lock SSH to your current public IP as a /32.
export TF_VAR_admin_ip_cidr="$(curl -s ifconfig.me)/32"

# Your domain.
export TF_VAR_domain_name="scribe.example.com"

# (Optional) an existing EC2 key pair name if you want SSH in addition to SSM.
# export TF_VAR_key_name="my-existing-keypair"

terraform init
terraform plan -out=plan.out
terraform apply plan.out
```

Capture the outputs — you'll need them in later phases:

```bash
terraform output                       # full list (no secret VALUES are shown)
terraform output -raw ec2_public_ip    # the EIP, for DNS
terraform output -raw rds_endpoint     # DB host, for the db secret
terraform output -raw secret_arn_db
terraform output -raw secret_arn_openai
terraform output -raw secret_arn_jwt
terraform output -raw ssm_command
```

> RDS takes several minutes to come up. `terraform apply` will block until it's
> available. The EC2 user_data bootstrap (nginx, Node, certbot, psql client) runs
> on first boot and finishes a minute or two after the instance is `running`.

---

## Phase B — DNS A record -> EIP

Create an **A record** for your domain pointing at the Elastic IP:

```bash
EIP="$(terraform output -raw ec2_public_ip)"
echo "Create:  scribe.example.com.  A  $EIP"
```

Do this in your DNS provider (Route 53, Cloudflare, etc.). Then wait for
propagation — certbot in Phase D will fail until the name resolves to the EIP:

```bash
# Repeat until this prints the EIP from above.
dig +short scribe.example.com
# or
nslookup scribe.example.com
```

A quick HTTP sanity check once it resolves (expect a 502 — apps aren't running
yet, but nginx is answering, which proves DNS + SG + nginx are good):

```bash
curl -I http://scribe.example.com/
```

---

## Phase C — Populate the three secrets (out-of-band)

The secret CONTAINERS exist (created by Terraform) but hold placeholders. Inject
real values now with `put-secret-value`. **These commands are the only place the
real values exist outside the running app — they never go into Terraform.**

```bash
REGION="us-east-1"                                # match var.region
RDS_HOST="$(terraform output -raw rds_endpoint)"
DB_ARN="$(terraform output -raw secret_arn_db)"
OPENAI_ARN="$(terraform output -raw secret_arn_openai)"
JWT_ARN="$(terraform output -raw secret_arn_jwt)"

# --- DB secret: connection details. Note sslmode=require (rds.force_ssl=1). ---
# Use the SAME password you exported as TF_VAR_db_password in Phase A.
DB_JSON=$(cat <<JSON
{
  "host": "$RDS_HOST",
  "port": 5432,
  "dbname": "scribe",
  "username": "scribe_admin",
  "password": "$TF_VAR_db_password",
  "url": "postgresql://scribe_admin:$TF_VAR_db_password@$RDS_HOST:5432/scribe?sslmode=require"
}
JSON
)
aws secretsmanager put-secret-value --region us-east-1 \
  --secret-id "$DB_ARN" --secret-string "$DB_JSON"

# --- OpenAI key ---
aws secretsmanager put-secret-value --region us-east-1 \
  --secret-id "$OPENAI_ARN" \
  --secret-string '{"api_key":"sk-REPLACE_WITH_REAL_OPENAI_KEY"}'

# --- JWT signing secret (generate a strong random one) ---
aws secretsmanager put-secret-value --region us-east-1 \
  --secret-id "$JWT_ARN" \
  --secret-string "{\"secret\":\"$(openssl rand -hex 32)\"}"
```

Verify the containers now have a real value (DescribeSecret shows metadata; do
NOT print the value into shared logs):

```bash
aws secretsmanager describe-secret --region us-east-1 --secret-id "$DB_ARN" \
  --query 'Name'
```

---

## Phase D — Shell in, run certbot, get a valid cert

Open a shell on the box. SSM is preferred (no inbound SSH needed):

```bash
$(terraform output -raw ssm_command)
# fallback if you set key_name and your IP is in admin_ip_cidr:
# ssh -i <key>.pem ec2-user@$EIP
```

On the instance, confirm the bootstrap finished and nginx is serving:

```bash
sudo systemctl status nginx --no-pager
sudo nginx -t
cloud-init status            # should be 'done'
```

Run certbot (it edits the live nginx config to add the 443 server, the cert
paths, and a port-80 -> 443 redirect):

```bash
sudo certbot --nginx \
  -d scribe.example.com \
  --email you@example.com \
  --agree-tos --redirect --non-interactive
```

**Reconcile streaming config.** Plain `certbot --nginx` carries over the existing
`location` blocks, including the SSE streaming block from the baseline — but
double-check it survived into the 443 server. Compare against the reference
`templates/nginx-scribe.conf`; if the streaming `location ~ ^/api/(encounters|events)`
block is missing from `/etc/nginx/conf.d/scribe.conf`, add it back, then:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

Verify the cert is real and valid (not self-signed):

```bash
# From the instance or your laptop:
curl -Iv https://scribe.example.com/ 2>&1 | grep -Ei 'issuer|HTTP/|subject'
echo | openssl s_client -connect scribe.example.com:443 -servername scribe.example.com 2>/dev/null \
  | openssl x509 -noout -issuer -dates
# Issuer should be Let's Encrypt (R3/E1/etc.), not your own CN.
```

---

## Phase E — Enable pgvector + migrate + seed (from the EC2 box)

The DB is private, so this must run **from the instance** (it cannot be reached
from your laptop — that's the whole point, demonstrated in Phase H).

Still on the instance, pull the DB URL straight from Secrets Manager (the
instance role already has read access):

```bash
DB_URL="$(aws secretsmanager get-secret-value --region us-east-1 \
  --secret-id scribe/db --query SecretString --output text | python3 -c 'import sys,json;print(json.load(sys.stdin)["url"])')"

# pgvector ships with RDS PG16 — enable it once per database. No preload needed.
psql "$DB_URL" -c "CREATE EXTENSION IF NOT EXISTS vector;"
psql "$DB_URL" -c "\dx"        # confirm 'vector' is listed
```

After the app code is on the box (Phase F), run migrations + seed using the same
in-process secret loading the app uses (or pass `DATABASE_URL=$DB_URL`):

```bash
cd /opt/scribe/apps/api
sudo -u scribe DATABASE_URL="$DB_URL" npm run migrate
sudo -u scribe DATABASE_URL="$DB_URL" npm run seed     # ICD-10 subset, demo accounts, templates
```

> Ordering note: if your migrations create vector columns/indexes, the
> `CREATE EXTENSION vector` above must run first (it does, here).

---

## Phase F — Clone, build, and start the app services

On the instance, as the `scribe` user, into `/opt/scribe`:

```bash
sudo -u scribe git clone https://github.com/<you>/<repo>.git /opt/scribe/src
# Adjust paths to your monorepo layout; the units expect:
#   /opt/scribe/apps/api  (Express; built to dist/server.js)
#   /opt/scribe/apps/web  (Next.js)
# e.g. symlink or copy the built apps into place, or set WorkingDirectory to match.

# API
cd /opt/scribe/apps/api
sudo -u scribe npm ci
sudo -u scribe npm run build      # -> dist/server.js

# Web
cd /opt/scribe/apps/web
sudo -u scribe npm ci
sudo -u scribe npm run build      # -> .next
```

> **t3.small OOM warning.** `next build` is memory-hungry and can be OOM-killed on
> a 2 GB t3.small. Options:
> 1. Add swap (simplest):
>    ```bash
>    sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
>    sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
>    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
>    ```
> 2. Temporarily bump `instance_type` to `t3.medium` (`terraform apply`), build,
>    then drop back down.
> 3. Build the `.next` artifact in CI and ship it.

Start both services (they bind loopback only):

```bash
sudo systemctl enable --now scribe-backend.service
sudo systemctl enable --now scribe-frontend.service
sudo systemctl status scribe-backend scribe-frontend --no-pager
journalctl -u scribe-backend -n 50 --no-pager
```

Confirm the backend successfully fetched its secrets at startup (look for a clean
boot, a Postgres pool connect, and no "REPLACE_ME" anywhere).

---

## Phase G — Smoke test (including SSE streaming)

From your laptop:

```bash
# App loads over HTTPS.
curl -I https://scribe.example.com/

# Login endpoint responds (adjust to your API shape).
curl -s -X POST https://scribe.example.com/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"provider1@example.com","password":"demo"}' | head

# SSE streaming: -N disables curl buffering so you SEE tokens arrive incrementally
# rather than all at once. You should observe a trickle of `data:` lines, not one
# dump after a long pause.
TOKEN="<jwt-from-login>"
curl -N https://scribe.example.com/api/encounters/<id>/generate \
  -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"transcript":"patient reports knee pain for two weeks ..."}'
```

If tokens arrive in one burst, recheck the streaming `location` block (buffering
must be off) and that the backend sends `X-Accel-Buffering: no`.

---

## Phase H — Demonstrate RDS is private (for the walkthrough)

These are the proofs to show on camera. Three independent layers isolate RDS.

**1. External psql hangs / times out (no public path).** From your laptop:

```bash
RDS_HOST="$(terraform output -raw rds_endpoint)"
# Connection attempt should TIME OUT (TCP never completes) — RDS has no public IP
# and its SG only allows the EC2 SG. Ctrl-C after ~15s.
timeout 15 psql "postgresql://scribe_admin@$RDS_HOST:5432/scribe?sslmode=require" \
  || echo ">>> Expected: timed out / could not connect (RDS is private)."
```

**2. From the EC2 box it connects fine** (same host, allowed path). On the instance:

```bash
DB_URL="$(aws secretsmanager get-secret-value --region us-east-1 \
  --secret-id scribe/db --query SecretString --output text | python3 -c 'import sys,json;print(json.load(sys.stdin)["url"])')"
psql "$DB_URL" -c "select now();"     # succeeds
```

**3. Console / API confirmations:**

```bash
# Publicly accessible: No
aws rds describe-db-instances --region us-east-1 \
  --db-instance-identifier scribe-db \
  --query 'DBInstances[0].PubliclyAccessible'      # -> false

# Private route table has NO 0.0.0.0/0 route (local only).
PRIV_RT=$(aws ec2 describe-route-tables --region us-east-1 \
  --filters "Name=tag:Name,Values=scribe-private-rt" \
  --query 'RouteTables[0].Routes' --output json)
echo "$PRIV_RT"     # should contain only the VPC-local route, no igw/nat 0.0.0.0/0
```

**4. App ports 3000/4000 are not exposed.** From your laptop:

```bash
# Both should TIME OUT — apps bind 127.0.0.1 and the SG has no 3000/4000 rule.
timeout 10 curl -sv http://scribe.example.com:3000/ || echo ">>> Expected: timed out (3000 not exposed)."
timeout 10 curl -sv http://scribe.example.com:4000/ || echo ">>> Expected: timed out (4000 not exposed)."

# Confirm the SG genuinely has no 3000/4000 ingress:
aws ec2 describe-security-groups --region us-east-1 \
  --filters "Name=group-name,Values=scribe-ec2-sg" \
  --query 'SecurityGroups[0].IpPermissions[].FromPort'   # -> [443, 80, 22] only
```

On the instance, prove the apps are listening on loopback only:

```bash
sudo ss -ltnp | grep -E ':3000|:4000'   # Local Address shows 127.0.0.1, not 0.0.0.0
```

---

## Teardown

```bash
cd infra/

# 1. RDS has deletion_protection = true; disable it first.
aws rds modify-db-instance --region us-east-1 \
  --db-instance-identifier scribe-db \
  --no-deletion-protection --apply-immediately
#   ...or set `deletion_protection = false` in rds.tf and `terraform apply`.

# Wait until the modification settles.
aws rds wait db-instance-available --region us-east-1 --db-instance-identifier scribe-db

# 2. Destroy everything Terraform manages.
terraform destroy

# 3. The secrets use recovery_window_in_days = 0, so `terraform destroy` deletes
#    them immediately. If any linger (e.g. created/modified out-of-band), force-delete:
for n in scribe/db scribe/openai scribe/jwt; do
  aws secretsmanager delete-secret --region us-east-1 \
    --secret-id "$n" --force-delete-without-recovery || true
done

# 4. Unset the env secret.
unset TF_VAR_db_password
```

> If `terraform destroy` errors on the EIP or VPC because of lingering ENIs, give
> RDS a minute to finish deleting and re-run destroy.
