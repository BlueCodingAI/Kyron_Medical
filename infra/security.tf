# security.tf
# -----------------------------------------------------------------------------
# Security groups -- the stateful firewall in front of EC2 and RDS.
#
# Two SGs:
#   ec2_sg : the public app host. Allows 443/80 from anywhere (nginx) and 22
#            from the operator's IP only. Egress wide open (needs to reach
#            OpenAI, package mirrors, ACME, Secrets Manager, etc).
#   rds_sg : Postgres. Ingress 5432 ONLY from ec2_sg (SG-to-SG reference, not a
#            CIDR), so the database is reachable solely by the app host.
# -----------------------------------------------------------------------------

# ---- EC2 (public app host) SG ------------------------------------------------
resource "aws_security_group" "ec2_sg" {
  name        = "${var.project}-ec2-sg"
  description = "App host: 80/443 from internet (nginx), 22 from admin IP only."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project}-ec2-sg"
  }
}

# HTTPS -- the real, certbot-issued endpoint that physicians hit.
resource "aws_security_group_rule" "ec2_ingress_https" {
  type              = "ingress"
  security_group_id = aws_security_group.ec2_sg.id
  from_port         = 443
  to_port           = 443
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"]
  description       = "HTTPS from anywhere (nginx TLS termination)."
}

# HTTP -- needed so nginx can serve the ACME http-01 challenge and 301 -> HTTPS.
resource "aws_security_group_rule" "ec2_ingress_http" {
  type              = "ingress"
  security_group_id = aws_security_group.ec2_sg.id
  from_port         = 80
  to_port           = 80
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"]
  description       = "HTTP from anywhere (ACME challenge + redirect to HTTPS)."
}

# SSH -- scoped to the operator's CIDR only. SSM Session Manager is preferred and
# requires no inbound rule at all (see iam.tf); this is a break-glass path.
resource "aws_security_group_rule" "ec2_ingress_ssh" {
  type              = "ingress"
  security_group_id = aws_security_group.ec2_sg.id
  from_port         = 22
  to_port           = 22
  protocol          = "tcp"
  cidr_blocks       = [var.admin_ip_cidr]
  description       = "SSH from admin IP only (break-glass; prefer SSM)."
}

# IMPORTANT -- application ports 3000 (Next.js) and 4000 (Express) are
# DELIBERATELY ABSENT from this security group. Both app processes bind to
# 127.0.0.1 (loopback) on the instance, so they are not listening on any
# routable interface to begin with. The ONLY way in is nginx on 443, which
# reverse-proxies to those loopback ports. Even if the SG were widened, nothing
# external could reach 3000/4000. This satisfies the requirement that the app
# process is never directly exposed on 80/443 (or anywhere else).
resource "aws_security_group_rule" "ec2_egress_all" {
  type              = "egress"
  security_group_id = aws_security_group.ec2_sg.id
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  cidr_blocks       = ["0.0.0.0/0"]
  description       = "All egress (OpenAI API, package repos, ACME, Secrets Manager)."
}

# ---- RDS (private Postgres) SG -----------------------------------------------
resource "aws_security_group" "rds_sg" {
  name        = "${var.project}-rds-sg"
  description = "Postgres 5432 reachable only from the app host SG."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project}-rds-sg"
  }
}

# 5432 from the EC2 SG ONLY. Using `source_security_group_id` (not a CIDR) means
# the rule tracks SG membership: only ENIs in ec2_sg may open a Postgres
# connection, regardless of their IP. This is RDS-isolation layer #2 (layer #1
# is the no-internet private route table; layer #3 is publicly_accessible=false).
resource "aws_security_group_rule" "rds_ingress_pg_from_ec2" {
  type                     = "ingress"
  security_group_id        = aws_security_group.rds_sg.id
  from_port                = 5432
  to_port                  = 5432
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.ec2_sg.id
  description              = "Postgres from the app host SG only (no CIDR ingress)."
}

# No egress rule defined for rds_sg. AWS applies the default allow-all-egress to
# new SGs, but RDS never initiates outbound connections in this design and the
# private route table has no internet path, so egress is effectively inert.
