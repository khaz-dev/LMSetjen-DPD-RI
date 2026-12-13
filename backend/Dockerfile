# ============================================
# Multi-Stage Dockerfile for Django Backend
# LMSetjen DPD RI - Learning Management System
# ============================================

# Stage 1: Base Python Image
FROM python:3.11-slim as base

# Set environment variables
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Install system dependencies (including PostgreSQL 18 client from PGDG to match host PostgreSQL 18)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    gnupg \
    gcc \
    g++ \
    libpq-dev \
    ffmpeg \
    libmagic1 \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-18 \
    && rm -rf /var/lib/apt/lists/*

# Create app user
RUN useradd -m -u 1000 appuser && \
    mkdir -p /app && \
    chown -R appuser:appuser /app

# Add custom CA certificate for CMB DPD API (DigiCert)
# This ensures Python's requests library can verify the SSL certificate for cmb.dpd.go.id
RUN mkdir -p /usr/local/share/ca-certificates/custom
COPY ca-certificates/cmb-dpd.crt /usr/local/share/ca-certificates/custom/
RUN update-ca-certificates

WORKDIR /app

# ============================================
# Stage 2: Dependencies
FROM base as dependencies

# Copy requirements first (for better caching)
COPY --chown=appuser:appuser requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt

# ============================================
# Stage 3: Production Image
FROM base as production

# Copy installed packages from dependencies stage
COPY --from=dependencies /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=dependencies /usr/local/bin /usr/local/bin

# Append CMB DPD certificate to certifi's CA bundle so Python requests library trusts it.
# Python's requests uses certifi's bundle, not the system CA store.
RUN python -c "import certifi; bundle=certifi.where(); open(bundle,'ab').write(open('/usr/local/share/ca-certificates/custom/cmb-dpd.crt','rb').read()); print(f'Appended CMB cert to certifi bundle: {bundle}')"

# Copy application code
COPY --chown=appuser:appuser . .

# Create necessary directories with proper permissions
RUN mkdir -p /app/media /app/static /app/staticfiles /app/logs /app/temp_uploads && \
    chown -R appuser:appuser /app/media /app/static /app/staticfiles /app/logs /app/temp_uploads && \
    chmod -R 755 /app/media /app/static /app/staticfiles /app/logs /app/temp_uploads && \
    chmod -R g+w /app/media /app/static /app/staticfiles /app/logs /app/temp_uploads

# Ensure /app directory itself is writable by appuser
RUN chmod -R 755 /app && chmod g+w /app

# Switch to non-root user
USER appuser

# Expose port
EXPOSE 8001

# Health check - mark request as HTTPS via proxy header so SECURE_SSL_REDIRECT doesn't trigger 301.
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD python -c "import urllib.request; req = urllib.request.Request('http://localhost:8001/api/v1/health/', headers={'Host': 'localhost', 'X-Forwarded-Proto': 'https'}); response = urllib.request.urlopen(req, timeout=5); exit(0 if response.status == 200 else 1)" || exit 1

# Default command - migrations and collectstatic are handled in docker-compose
CMD ["gunicorn", "--bind", "0.0.0.0:8001", "--workers", "2", "--threads", "2", "--timeout", "120", "--access-logfile", "-", "--error-logfile", "-", "--log-level", "info", "backend.wsgi:application"]
