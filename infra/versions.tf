# versions.tf
# -----------------------------------------------------------------------------
# Terraform + provider version pins and the AWS provider configuration.
#
# Pinning the Terraform core and the AWS provider keeps `terraform apply`
# reproducible across machines and over time. Loosening these pins is a
# deliberate, reviewed action -- not an accident of "latest".
# -----------------------------------------------------------------------------

terraform {
  # Terraform 1.5 introduced `check` blocks and import blocks; we require it as
  # a sane floor. Anything >= 1.5 (including 1.6/1.7/1.8) is acceptable.
  required_version = ">= 1.5"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

# The AWS provider. Region is driven entirely by var.region (default us-east-1)
# so the same code can be retargeted without edits. Credentials are NOT set
# here -- they come from the standard AWS credential chain (env vars, shared
# config/credentials file, or an instance/SSO profile). Never hardcode keys.
provider "aws" {
  region = var.region

  # Tags applied to every taggable resource the provider creates. This makes
  # cost allocation and "what did this stack create?" trivially answerable.
  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
      Stack     = "ai-clinical-scribe"
    }
  }
}
