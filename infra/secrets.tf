# secrets.tf
# -----------------------------------------------------------------------------
# Secrets Manager CONTAINERS for the three runtime secrets the app needs:
#
#   ${project}/db      -> JSON: { host, port, dbname, username, password, url }
#   ${project}/openai  -> JSON: { api_key }
#   ${project}/jwt     -> JSON: { secret }
#
# !!! REAL SECRET VALUES NEVER LIVE IN TERRAFORM !!!
# Terraform creates the empty secret containers (and IAM grants the EC2 role read
# access to them, see iam.tf). The actual values are injected OUT-OF-BAND with
# `aws secretsmanager put-secret-value` during deployment (RUNBOOK phase C), so
# they never touch Terraform state, .tfvars, or version control. The Express
# backend reads them at runtime via the instance role + AWS SDK -- there is no
# EnvironmentFile and no .env on disk.
#
# The optional placeholder secret_version below seeds a dummy JSON so the secret
# is in a valid state immediately after apply (some tooling dislikes a secret
# with no versions). The `lifecycle.ignore_changes` block ensures Terraform will
# NEVER overwrite the real value you put-secret-value later, and never tries to
# manage / diff / print that value.
# -----------------------------------------------------------------------------

# ---- DB credentials ----------------------------------------------------------
resource "aws_secretsmanager_secret" "db" {
  name        = "${var.project}/db"
  description = "Postgres connection details for the scribe app (populated out-of-band)."

  # No recovery window in a demo so teardown can delete immediately. For prod,
  # raise this (default 30 days) to allow accidental-deletion recovery.
  recovery_window_in_days = 0

  tags = {
    Name = "${var.project}-db-secret"
  }
}

resource "aws_secretsmanager_secret_version" "db_placeholder" {
  secret_id = aws_secretsmanager_secret.db.id
  # Placeholder ONLY. Replaced out-of-band; see RUNBOOK phase C.
  secret_string = jsonencode({
    host     = "REPLACE_ME"
    port     = 5432
    dbname   = "scribe"
    username = "scribe_admin"
    password = "REPLACE_ME"
    url      = "REPLACE_ME"
  })

  lifecycle {
    # Never let `terraform apply` clobber the real value that operators inject.
    ignore_changes = [secret_string]
  }
}

# ---- OpenAI API key ----------------------------------------------------------
resource "aws_secretsmanager_secret" "openai" {
  name                    = "${var.project}/openai"
  description             = "OpenAI API key for SOAP-note generation (populated out-of-band)."
  recovery_window_in_days = 0

  tags = {
    Name = "${var.project}-openai-secret"
  }
}

resource "aws_secretsmanager_secret_version" "openai_placeholder" {
  secret_id = aws_secretsmanager_secret.openai.id
  secret_string = jsonencode({
    api_key = "REPLACE_ME"
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# ---- JWT signing secret ------------------------------------------------------
resource "aws_secretsmanager_secret" "jwt" {
  name                    = "${var.project}/jwt"
  description             = "JWT signing secret for auth tokens (populated out-of-band)."
  recovery_window_in_days = 0

  tags = {
    Name = "${var.project}-jwt-secret"
  }
}

resource "aws_secretsmanager_secret_version" "jwt_placeholder" {
  secret_id = aws_secretsmanager_secret.jwt.id
  secret_string = jsonencode({
    secret = "REPLACE_ME"
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}
