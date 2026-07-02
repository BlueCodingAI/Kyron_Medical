# network.tf
# -----------------------------------------------------------------------------
# Dedicated VPC with a public/private split across two AZs.
#
#   Public subnets  (10.0.0.0/24, 10.0.1.0/24)  -> route 0.0.0.0/0 to the IGW.
#                                                  The EC2 app host + its EIP live here.
#   Private subnets (10.0.10.0/24, 10.0.11.0/24)-> NO default route. RDS lives here.
#
# NAT GATEWAY: intentionally OMITTED.
#   * The EC2 instance sits in a PUBLIC subnet and has an Elastic IP, so its
#     outbound egress (dnf/yum, npm, GitHub, the OpenAI API, ACME/Let's Encrypt)
#     flows directly through the Internet Gateway -- no NAT needed.
#   * RDS lives in PRIVATE subnets and requires NO outbound internet access, so
#     it needs no NAT either.
#   * This saves the ~$32/mo + data-processing cost of a NAT gateway for a demo.
#   TRADE-OFF: if you later move the EC2 host into the private subnets for
#   defense-in-depth, those subnets would need a NAT gateway (or VPC endpoints
#   for S3/SSM/Secrets Manager/etc.) to retain outbound connectivity. Two private
#   subnets across AZs are already provisioned to make that migration easy.
# -----------------------------------------------------------------------------

# Discover the AZs available in the target region so we don't hardcode names.
data "aws_availability_zones" "available" {
  state = "available"
}

# ---- VPC ---------------------------------------------------------------------
resource "aws_vpc" "main" {
  cidr_block = var.vpc_cidr

  # Both required for RDS private DNS names and EC2 hostnames to resolve.
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "${var.project}-vpc"
  }
}

# ---- Internet Gateway --------------------------------------------------------
resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project}-igw"
  }
}

# ---- Public subnets (2 AZs) --------------------------------------------------
resource "aws_subnet" "public_a" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.0.0.0/24"
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.project}-public-a"
    Tier = "public"
  }
}

resource "aws_subnet" "public_b" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.0.1.0/24"
  availability_zone       = data.aws_availability_zones.available.names[1]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.project}-public-b"
    Tier = "public"
  }
}

# ---- Private subnets (2 AZs) -------------------------------------------------
# RDS requires a subnet group spanning >= 2 AZs even for a single-AZ instance.
resource "aws_subnet" "private_a" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.10.0/24"
  availability_zone = data.aws_availability_zones.available.names[0]

  tags = {
    Name = "${var.project}-private-a"
    Tier = "private"
  }
}

resource "aws_subnet" "private_b" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.11.0/24"
  availability_zone = data.aws_availability_zones.available.names[1]

  tags = {
    Name = "${var.project}-private-b"
    Tier = "private"
  }
}

# ---- Public route table: default route to the Internet Gateway ---------------
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = {
    Name = "${var.project}-public-rt"
  }
}

resource "aws_route_table_association" "public_a" {
  subnet_id      = aws_subnet.public_a.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "public_b" {
  subnet_id      = aws_subnet.public_b.id
  route_table_id = aws_route_table.public.id
}

# ---- Private route table: LOCAL ROUTE ONLY -----------------------------------
# Deliberately has NO 0.0.0.0/0 route. The only route is the implicit VPC-local
# route (the VPC CIDR), so anything in these subnets -- i.e. RDS -- can talk
# within the VPC but has zero path to or from the internet. This is one of the
# three layers that keep RDS private (see security.tf and rds.tf for the others).
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id

  # No `route {}` block on purpose. The VPC-local route is implicit.

  tags = {
    Name = "${var.project}-private-rt"
  }
}

resource "aws_route_table_association" "private_a" {
  subnet_id      = aws_subnet.private_a.id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "private_b" {
  subnet_id      = aws_subnet.private_b.id
  route_table_id = aws_route_table.private.id
}
