# iam.tf
# -----------------------------------------------------------------------------
# IAM for the EC2 app host. The instance assumes a role that can:
#   * read ONLY the three scribe secrets from Secrets Manager (least privilege),
#   * be managed via SSM Session Manager (AmazonSSMManagedInstanceCore).
#
# No long-lived keys ever live on the box -- the AWS SDK inside the Express
# backend uses the instance role's temporary credentials (via IMDSv2) to fetch
# secrets at startup.
# -----------------------------------------------------------------------------

# Trust policy: only the EC2 service may assume this role.
data "aws_iam_policy_document" "ec2_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "ec2" {
  name               = "${var.project}-ec2-role"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json

  tags = {
    Name = "${var.project}-ec2-role"
  }
}

# Least-privilege secrets policy: GetSecretValue (+ Describe) scoped to exactly
# the three secret ARNs created in secrets.tf. Secrets Manager appends a random
# 6-char suffix to ARNs, so we append "-*" to each ARN to match the versioned
# ARN form while still scoping to these specific secrets (no wildcards over the
# whole namespace).
data "aws_iam_policy_document" "secrets_read" {
  statement {
    sid    = "ReadScribeSecrets"
    effect = "Allow"
    actions = [
      "secretsmanager:GetSecretValue",
      "secretsmanager:DescribeSecret",
    ]
    resources = [
      "${aws_secretsmanager_secret.db.arn}-*",
      "${aws_secretsmanager_secret.openai.arn}-*",
      "${aws_secretsmanager_secret.jwt.arn}-*",
    ]
  }
}

resource "aws_iam_role_policy" "secrets_read" {
  name   = "${var.project}-secrets-read"
  role   = aws_iam_role.ec2.id
  policy = data.aws_iam_policy_document.secrets_read.json
}

# SSM Session Manager: gives us a browser/CLI shell with no inbound SSH at all.
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# Instance profile is the wrapper EC2 actually attaches (see ec2.tf).
resource "aws_iam_instance_profile" "ec2" {
  name = "${var.project}-ec2-profile"
  role = aws_iam_role.ec2.name

  tags = {
    Name = "${var.project}-ec2-profile"
  }
}
