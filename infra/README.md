# Infrastructure — AI Clinical Scribe Platform

Terraform (>= 1.5, AWS provider ~> 5.0) for a single-instance deployment of the
AI Clinical Scribe: a Next.js frontend + an Express API behind nginx on one EC2
host, with PostgreSQL 16 (pgvector) on a private RDS instance, secrets in AWS
Secrets Manager, and a valid Let's Encrypt certificate.

> **To deploy, follow [`RUNBOOK.md`](./RUNBOOK.md).** This README is the design
> overview; the runbook is the step-by-step.

---

## Topology

```
                          Internet
                             │
                  443 / 80 (┃) 22 (admin IP only)
                             ▼
        ┌──────────────────────────────────────────────┐
        │  EC2 (public subnet A, Elastic IP)            │
        │                                                │
        │   nginx :443  ── TLS termination (certbot)     │
        │     ├── location /        → 127.0.0.1:3000  (Next.js)
        │     ├── location /api/    → 127.0.0.1:4000  (Express)
        │     └── /api/(encounters|events)  → :4000  (SSE, unbuffered)
        │                                                │
        │   systemd: scribe-frontend, scribe-backend     │
        │   secrets fetched at runtime via instance role │
        └───────────────────────┬────────────────────────┘
                                 │ 5432 (SG-to-SG only)
                                 ▼
        ┌──────────────────────────────────────────────┐
        │  RDS PostgreSQL 16 (private subnets, no public │
        │  IP, no internet route)  — pgvector enabled    │
        └──────────────────────────────────────────────┘

   Secrets Manager:  scribe/db   scribe/openai   scribe/jwt
   (containers created by TF; values injected out-of-band; read by EC2 role)
```

---

## File map

| File | Purpose |
|------|---------|
| `versions.tf` | Terraform + AWS provider version pins; provider + default tags. |
| `variables.tf` | All inputs. Required (no default): `admin_ip_cidr`, `domain_name`, `db_password` (sensitive, env-sourced). |
| `network.tf` | VPC, IGW, 2 public + 2 private subnets, public route table → IGW, private route table (local only, **no NAT**). |
| `security.tf` | `ec2_sg` (80/443 open, 22 from admin), `rds_sg` (5432 from `ec2_sg` only). App ports 3000/4000 intentionally absent. |
| `rds.tf` | DB subnet group (private), parameter group (`rds.force_ssl=1`), private encrypted Postgres 16 instance. |
| `secrets.tf` | Three empty Secrets Manager containers (`db`/`openai`/`jwt`) + ignored placeholders. **No real values.** |
| `iam.tf` | EC2 role: least-privilege `GetSecretValue` on the 3 secret ARNs + `AmazonSSMManagedInstanceCore`; instance profile. |
| `ec2.tf` | AL2023 instance (IMDSv2, encrypted gp3 30 GB) in public subnet A + Elastic IP; `user_data` bootstrap. |
| `outputs.tf` | EIP, RDS endpoint/port/db name, the 3 secret ARNs, ssh/ssm commands. **No secret values output.** |
| `templates/user_data.sh.tftpl` | First-boot bootstrap: packages, `scribe` user, nginx HTTP baseline, systemd units. Idempotent, secret-free. |
| `templates/nginx-scribe.conf` | Reference of the post-certbot end-state (TLS + SSE streaming tuning). |
| `templates/scribe-backend.service` / `scribe-frontend.service` | Reference systemd units (same content user_data writes). |
| `terraform.tfvars.example` | Placeholder values to copy to `terraform.tfvars`. |
| `.gitignore` | Excludes state, `.terraform/`, real `*.tfvars` (keeps `*.tfvars.example`), plans, logs. |
| `RUNBOOK.md` | Full deploy walkthrough, phases A–H + teardown. |

---

## Security model

**1. RDS isolation — three independent layers** (any one alone would block public
access; together they're defense-in-depth):
- **Network:** RDS sits in private subnets whose route table has *no* `0.0.0.0/0`
  route — there is no path to or from the internet.
- **Firewall:** `rds_sg` permits 5432 only from `ec2_sg` (a security-group
  reference, not a CIDR), so only the app host's ENI can connect.
- **RDS setting:** `publicly_accessible = false` — RDS assigns no public endpoint.
- Plus `rds.force_ssl = 1` and `storage_encrypted = true` (in transit + at rest).

**2. Secrets handling:**
- Terraform creates only empty secret *containers*. Real values (`db_password`,
  OpenAI key, JWT secret) are injected out-of-band via `aws secretsmanager
  put-secret-value` and never enter Terraform state, `.tfvars`, or git.
- The EC2 role can `GetSecretValue` on exactly those three ARNs — nothing else.
- The Express backend loads secrets in-process at startup via the instance role
  (IMDSv2 enforced); there is no `EnvironmentFile` and no `.env` on disk.
- `db_password` is env-sourced (`TF_VAR_db_password`); no outputs expose any
  secret value.

**3. No app ports exposed:**
- Next.js (3000) and Express (4000) bind `127.0.0.1` only and are not in any
  security group rule. The single public entrypoint is nginx on 443; everything
  reaches the apps through the reverse proxy. (See `RUNBOOK.md` Phase H for the
  on-camera proof.)

**4. Host hardening:** IMDSv2 required, SSM Session Manager as the primary shell
(no inbound SSH required), SSH restricted to the operator's `/32` as break-glass,
encrypted root volume, latest AL2023 AMI resolved at plan time.

---

## Cost / scope notes (demo vs. prod)

- **No NAT gateway** — EC2 egresses via the IGW (it's in a public subnet with an
  EIP); RDS needs no egress. Saves ~$32/mo. Moving EC2 to private subnets later
  would require a NAT gateway or VPC endpoints.
- `multi_az = false`, `t3.small`, `db.t4g.micro`, `skip_final_snapshot = true`,
  `deletion_protection = true` — flip these for production HA/durability as noted
  inline in `rds.tf`.

See **[`RUNBOOK.md`](./RUNBOOK.md)** for deployment.
