# ec2.tf
# -----------------------------------------------------------------------------
# The single all-in-one app host: nginx (reverse proxy + TLS) in front of the
# Next.js frontend (127.0.0.1:3000) and the Express API (127.0.0.1:4000), both
# running as systemd services. Sits in public subnet A behind a stable EIP.
# -----------------------------------------------------------------------------

# Latest Amazon Linux 2023 x86_64 AMI, resolved at plan time from the public SSM
# parameter AWS maintains. This means we always launch a patched, current AMI
# without hardcoding an AMI ID that rots.
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "app" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public_a.id
  vpc_security_group_ids = [aws_security_group.ec2_sg.id]
  iam_instance_profile   = aws_iam_instance_profile.ec2.name
  key_name               = var.key_name # null -> no SSH key; rely on SSM.

  # Enforce IMDSv2 (token-required). Mitigates SSRF-style credential theft from
  # the instance metadata service -- relevant because the app fetches secrets
  # via the instance role.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  # Encrypted gp3 root volume, generously sized so npm installs / Next.js builds
  # don't run the disk out from under us.
  root_block_device {
    volume_type           = "gp3"
    volume_size           = 30
    encrypted             = true
    delete_on_termination = true
  }

  # Bootstrap: installs nginx/Node/git/certbot/psql, lays down the HTTP-only
  # nginx baseline + the two systemd units, and starts nginx. Heavy work (clone,
  # build, certbot, secret population, DB migrate/seed) is in the RUNBOOK.
  user_data = templatefile("${path.module}/templates/user_data.sh.tftpl", {
    project     = var.project
    domain_name = var.domain_name
    region      = var.region
  })

  # Re-run user_data if the template changes (so the bootstrap stays in sync).
  user_data_replace_on_change = true

  tags = {
    Name = "${var.project}-app"
  }
}

# Stable public IP. DNS A record points here (RUNBOOK phase B), and it survives
# instance stop/start so the cert + DNS don't break.
resource "aws_eip" "app" {
  domain   = "vpc"
  instance = aws_instance.app.id

  tags = {
    Name = "${var.project}-eip"
  }

  # EIP association needs the IGW route to exist first.
  depends_on = [aws_internet_gateway.main]
}
