# outputs.tf
# -----------------------------------------------------------------------------
# Stack outputs. These are operational pointers (endpoints, ARNs, ready-to-paste
# commands) used throughout the RUNBOOK.
#
# DELIBERATELY ABSENT: no secret VALUES are output here -- not the DB password,
# not the OpenAI key, not the JWT secret, not even the secret_strings. Only the
# secret ARNs (which are non-sensitive identifiers) are exposed, so operators can
# reference them in `aws secretsmanager put-secret-value` without leaking anything
# into `terraform output` / state logs / CI artifacts.
# -----------------------------------------------------------------------------

output "ec2_public_ip" {
  description = "Elastic IP of the app host. Point your domain's DNS A record here."
  value       = aws_eip.app.public_ip
}

output "rds_endpoint" {
  description = "RDS hostname (address only, no port). Use as the DB secret 'host'."
  value       = aws_db_instance.main.address
}

output "rds_port" {
  description = "RDS port."
  value       = aws_db_instance.main.port
}

output "db_name" {
  description = "Initial database name."
  value       = aws_db_instance.main.db_name
}

output "secret_arn_db" {
  description = "ARN of the DB-credentials secret container (value populated out-of-band)."
  value       = aws_secretsmanager_secret.db.arn
}

output "secret_arn_openai" {
  description = "ARN of the OpenAI-key secret container (value populated out-of-band)."
  value       = aws_secretsmanager_secret.openai.arn
}

output "secret_arn_jwt" {
  description = "ARN of the JWT-secret container (value populated out-of-band)."
  value       = aws_secretsmanager_secret.jwt.arn
}

output "ssm_command" {
  description = "Open a shell on the app host via SSM Session Manager (no SSH/inbound 22 needed)."
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${var.region}"
}

output "ssh_command" {
  description = "SSH to the app host (only works if key_name was set and your IP is in admin_ip_cidr)."
  value       = var.key_name == null ? "set var.key_name to enable SSH; otherwise use ssm_command" : "ssh -i <path-to-${var.key_name}.pem> ec2-user@${aws_eip.app.public_ip}"
}

output "app_url" {
  description = "Public HTTPS URL once DNS + certbot are done."
  value       = "https://${var.domain_name}"
}
