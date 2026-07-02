# variables.tf
# -----------------------------------------------------------------------------
# All input variables for the stack. Required variables (no `default`) force the
# operator to supply a value -- this is intentional for anything environment- or
# security-specific (admin IP, domain, DB password).
# -----------------------------------------------------------------------------

variable "region" {
  description = "AWS region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "project" {
  description = "Short project slug used to prefix resource Name tags and Secrets Manager paths."
  type        = string
  default     = "scribe"
}

variable "admin_ip_cidr" {
  description = <<-EOT
    CIDR allowed to reach SSH (port 22) on the EC2 instance. REQUIRED -- there is
    no default so you cannot accidentally expose SSH to the world. Supply your
    current public IP as a /32, e.g. "203.0.113.7/32".
    A convenient way to derive it:  export TF_VAR_admin_ip_cidr="$(curl -s ifconfig.me)/32"
    Note: SSM Session Manager (see iam.tf) is the preferred shell path and needs
    no inbound 22 at all -- this CIDR is a break-glass convenience.
  EOT
  type        = string

  validation {
    condition     = can(cidrhost(var.admin_ip_cidr, 0))
    error_message = "admin_ip_cidr must be a valid CIDR block, e.g. 203.0.113.7/32."
  }
}

variable "domain_name" {
  description = <<-EOT
    Fully-qualified domain the app will be served from (e.g. "scribe.example.com").
    REQUIRED. You will point a DNS A record for this name at the EC2 Elastic IP
    (see RUNBOOK phase B), and certbot will issue a Let's Encrypt cert for it.
  EOT
  type        = string

  validation {
    condition     = length(trimspace(var.domain_name)) > 0 && !strcontains(var.domain_name, "/")
    error_message = "domain_name must be a bare hostname like scribe.example.com (no scheme, no path)."
  }
}

variable "db_password" {
  description = <<-EOT
    Master password for the RDS PostgreSQL instance. REQUIRED, sensitive, and has
    NO default -- supply it out-of-band so it never lands in a .tfvars file or VCS:
        export TF_VAR_db_password="$(openssl rand -base64 24)"
    NOTE: this value WILL appear in Terraform state. Keep state in an encrypted,
    access-controlled backend. The application itself reads DB creds from Secrets
    Manager at runtime (see secrets.tf / RUNBOOK), not from this variable.
  EOT
  type        = string
  sensitive   = true

  validation {
    # RDS PostgreSQL requires 8..128 printable chars excluding / @ " and spaces.
    condition     = length(var.db_password) >= 16
    error_message = "db_password must be at least 16 characters."
  }
}

variable "instance_type" {
  description = "EC2 instance type for the all-in-one app host (nginx + Next.js + Express)."
  type        = string
  default     = "t3.small"
}

variable "db_instance_class" {
  description = "RDS instance class. db.t4g.micro (Graviton, burstable) is fine for a demo."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_engine_version" {
  description = "PostgreSQL engine version for RDS. Must be a 16.x that supports pgvector."
  type        = string
  default     = "16.4"
}

variable "key_name" {
  description = <<-EOT
    Name of an existing EC2 key pair for SSH. OPTIONAL -- leave null to rely solely
    on SSM Session Manager (recommended). If set, it must already exist in the
    target region; Terraform does not create it.
  EOT
  type        = string
  default     = null
}

variable "vpc_cidr" {
  description = "CIDR block for the dedicated VPC. Subnets are carved from this /16."
  type        = string
  default     = "10.0.0.0/16"
}
