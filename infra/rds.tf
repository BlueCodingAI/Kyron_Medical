# rds.tf
# -----------------------------------------------------------------------------
# PostgreSQL 16 on RDS, private-only, with pgvector available for ICD-10 / patient
# history semantic search.
#
# RDS PRIVACY (the requirement to demonstrate): three independent layers keep
# this database off the public internet --
#   1. It lives in the PRIVATE subnets, whose route table has no 0.0.0.0/0 route
#      (network.tf).
#   2. Its SG only accepts 5432 from the EC2 app SG (security.tf).
#   3. publicly_accessible = false here, so RDS assigns no public IP/DNS at all.
# -----------------------------------------------------------------------------

# Subnet group spanning the two PRIVATE subnets (RDS requires >= 2 AZs).
resource "aws_db_subnet_group" "main" {
  name       = "${var.project}-db-subnet-group"
  subnet_ids = [aws_subnet.private_a.id, aws_subnet.private_b.id]

  tags = {
    Name = "${var.project}-db-subnet-group"
  }
}

# Custom parameter group to force TLS on every client connection. The app's
# pg.Pool must connect with SSL (sslmode=require) -- see the DB secret URL.
resource "aws_db_parameter_group" "main" {
  name        = "${var.project}-pg16-params"
  family      = "postgres16"
  description = "Postgres 16 params for ${var.project}: force SSL."

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }

  # NOTE on pgvector: no preload / no special parameter is required. pgvector is
  # shipped with RDS Postgres 16 and is enabled per-database at runtime with a
  # single `CREATE EXTENSION IF NOT EXISTS vector;` (RUNBOOK phase E). It is NOT
  # a shared_preload_libraries extension, so nothing belongs in this group for it.

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_instance" "main" {
  identifier     = "${var.project}-db"
  engine         = "postgres"
  engine_version = var.db_engine_version
  instance_class = var.db_instance_class

  # Storage: 20 GiB gp3, encrypted at rest with the default AWS-managed KMS key.
  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  # ----- privacy + networking -----
  publicly_accessible    = false # layer 3 of RDS isolation -- no public endpoint.
  multi_az               = false # demo single-AZ; flip to true for prod HA failover.
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.rds_sg.id]
  parameter_group_name   = aws_db_parameter_group.main.name

  # ----- database + auth -----
  db_name  = "scribe"
  username = "scribe_admin"
  password = var.db_password # sourced from TF_VAR_db_password; see variables.tf.

  # ----- operational -----
  backup_retention_period     = 7
  auto_minor_version_upgrade  = true
  performance_insights_enabled = true
  apply_immediately           = true

  # deletion_protection blocks `terraform destroy` until disabled. To tear down:
  # set this to false (or `aws rds modify-db-instance ... --no-deletion-protection`),
  # apply, then destroy. See RUNBOOK teardown.
  deletion_protection = true

  # Demo convenience: do not snapshot on delete. For prod, set false and let RDS
  # take a final snapshot (and supply final_snapshot_identifier).
  skip_final_snapshot = true

  tags = {
    Name = "${var.project}-db"
  }
}
