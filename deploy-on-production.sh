################################################################################
#
#  LMSetjen DPD RI - Deploy on Production Server
#  Bash Deployment Script for Linux/Ubuntu Servers
#
#  This script runs ON the production server and deploys/updates
#  the LMS application on that same server.
#
#  USAGE:
#    chmod +x deploy-on-production.sh
#    ./deploy-on-production.sh --mode full-clean-build [--verbose]
#    ./deploy-on-production.sh --mode update-only [--verbose]
#    ./deploy-on-production.sh --mode update-with-data-refresh [--verbose]
#
#  MODES:
#    full-clean-build         Full rebuild, remove containers/volumes (FRESH START)
#    update-only              Pull latest code, rebuild, keep data (NORMAL UPDATE)
#    update-with-data-refresh Update code, refresh database schema (MIGRATION)
#
#  OPTIONS:
#    --mode <mode>           Deployment mode (required)
#    --verbose               Show detailed output
#    --help                  Show help message
#
#  EXAMPLES:
#    # Normal daily update (recommended)
#    ./deploy-on-production.sh --mode update-only
#
#    # Full clean rebuild (use with caution)
#    ./deploy-on-production.sh --mode full-clean-build
#
#    # Update with database migration
#    ./deploy-on-production.sh --mode update-with-data-refresh --verbose
#
#  ASSUMPTIONS:
#    - This script runs ON the target server itself
#    - Docker installed
#    - Project directory contains this script and docker-compose.yml
#    - SSH user has sudo access or is root
#
#  DEFAULT PATHS:
#    Project: directory containing this script
#    Backups: <project>/backups
#    Logs: <project>/backend/logs
#
################################################################################

set -euo pipefail

# ════════════════════════════════════════════════════════════════════════════
# Configuration
# ════════════════════════════════════════════════════════════════════════════

# Parse arguments
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE=""
VERBOSE="${VERBOSE:-false}"
FORCE_RECALCULATE_RANKINGS="${FORCE_RECALCULATE_RANKINGS:-false}"
SKIP_GIT_PULL="${SKIP_GIT_PULL:-false}"

# Project configuration
PROJECT_PATH="${SCRIPT_DIR}"
DOCKER_COMPOSE_FILE="${PROJECT_PATH}/docker-compose.yml"
ENV_FILE="${PROJECT_PATH}/.env"
BACKUP_DIR="${PROJECT_PATH}/backups"
DEPLOY_STATE_DIR="${PROJECT_PATH}/.deploy_state"
RANKING_RULES_VERSION="instructor-v2-20261219"
RANKING_MARKER_FILE="${DEPLOY_STATE_DIR}/ranking_rules_version"
HCDP_SEED_VERSION="persesjen-2025-2029-v3"
HCDP_SEED_MARKER_FILE="${DEPLOY_STATE_DIR}/hcdp_seed_version"
SKJ_SEED_VERSION="persesjen-5-2023-v2"
SKJ_SEED_MARKER_FILE="${DEPLOY_STATE_DIR}/skj_seed_version"
RUMPUN_SEED_VERSION="rumpun-7-v3"
RUMPUN_SEED_MARKER_FILE="${DEPLOY_STATE_DIR}/rumpun_seed_version"
UNOR_INDUK_VERSION="unor-induk-v1"
UNOR_INDUK_MARKER_FILE="${DEPLOY_STATE_DIR}/unor_induk_version"
SOTK_HIERARCHY_VERSION="sotk-hierarchy-v1"
SOTK_HIERARCHY_MARKER_FILE="${DEPLOY_STATE_DIR}/sotk_hierarchy_version"
HCDP_FORUM_SEED_VERSION="hcdp-forum-v2"
HCDP_FORUM_SEED_MARKER_FILE="${DEPLOY_STATE_DIR}/hcdp_forum_seed_version"
MANTATYPE_CORPU_VERSION="mantatype-corpu-v1"
MANTATYPE_CORPU_MARKER_FILE="${DEPLOY_STATE_DIR}/mantatype_corpu_version"
SEARCH_CLEANUP_VERSION="search-cleanup-corpu-v1"
SEARCH_CLEANUP_MARKER_FILE="${DEPLOY_STATE_DIR}/search_cleanup_version"

# Backup paths
BACKUP_TIMESTAMP=$(date +%Y%m%d_%H%M%S)
DB_BACKUP_FILE="${BACKUP_DIR}/lmsdb_backup_${BACKUP_TIMESTAMP}.sql"
DB_BACKUP_CREATED="false"
APP_BACKUP_DIR="${BACKUP_DIR}/app_backup_${BACKUP_TIMESTAMP}"
COMPOSE_BIN=""

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# ════════════════════════════════════════════════════════════════════════════
# Functions
# ════════════════════════════════════════════════════════════════════════════

print_header() {
    echo ""
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${CYAN}  $1${NC}"
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

print_info() {
    echo -e "${BLUE}ℹ️  $1${NC}"
}

print_step() {
    echo -e "${CYAN}→ $1${NC}"
}

print_verbose() {
    if [ "$VERBOSE" = "true" ]; then
        echo -e "${BLUE}   $1${NC}"
    fi
}

show_help() {
    echo ""
    echo "════════════════════════════════════════════════════════════════════════"
    echo "LMSetjen DPD RI - Server Deployment Script"
    echo "════════════════════════════════════════════════════════════════════════"
    echo ""
    echo "USAGE:"
    echo "  ./deploy-on-production.sh --mode <mode> [OPTIONS]"
    echo ""
    echo "MODES:"
    echo "  full-clean-build          Full rebuild (removes containers/volumes)"
    echo "  update-only               Update code and rebuild (keep data)"
    echo "  update-with-data-refresh  Update code and refresh database schema"
    echo ""
    echo "OPTIONS:"
    echo "  --mode <mode>             Deployment mode (required)"
    echo "  --recalculate-rankings    Force full ranking & points recalculation"
    echo "  --skip-pull               Skip git fetch/pull (deploy current working tree)"
    echo "  --verbose                 Show detailed output"
    echo "  --help                    Show this help message"
    echo ""
    echo "EXAMPLES:"
    echo "  # Normal update (recommended daily)"
    echo "  ./deploy-on-production.sh --mode update-only"
    echo ""
    echo "  # Full clean rebuild (careful with data!)"
    echo "  ./deploy-on-production.sh --mode full-clean-build"
    echo ""
    echo "  # Update with database refresh"
    echo "  ./deploy-on-production.sh --mode update-with-data-refresh --verbose"
    echo ""
    echo "PROJECT PATH:"
    echo "  ${PROJECT_PATH}"
    echo ""
    echo "BACKUPS LOCATION:"
    echo "  ${BACKUP_DIR}"
    echo ""
}

run_compose() {
    if [ "$COMPOSE_BIN" = "docker compose" ]; then
        docker compose -f "$DOCKER_COMPOSE_FILE" "$@"
    else
        docker-compose -f "$DOCKER_COMPOSE_FILE" "$@"
    fi
}

sync_environment_file() {
    if [ ! -f "$ENV_FILE" ]; then
        if [ -f "${PROJECT_PATH}/.env.production" ]; then
            cp -f "${PROJECT_PATH}/.env.production" "$ENV_FILE"
            print_info "Created .env from .env.production"
        else
            print_error "Neither .env.production nor .env found in: $PROJECT_PATH"
            exit 1
        fi
    else
        print_verbose "✓ Using existing .env file"
    fi
}

load_environment() {
    if [ ! -f "$ENV_FILE" ]; then
        print_error ".env file not found at: $ENV_FILE"
        exit 1
    fi

    get_env_value() {
        local key="$1"
        local val
        val="$(awk -F'=' -v search_key="$key" '$1 == search_key { val = substr($0, index($0, "=") + 1); sub(/\r$/, "", val); print val; exit }' "$ENV_FILE")"
        if [[ "$val" =~ ^\"(.*)\"$ ]] || [[ "$val" =~ ^\'(.*)\'$ ]]; then
            val="${BASH_REMATCH[1]}"
        fi
        printf '%s' "$val"
    }

    DB_NAME="$(get_env_value "DB_NAME")"
    DB_USER="$(get_env_value "DB_USER")"
    DB_PASSWORD="$(get_env_value "DB_PASSWORD")"
    DB_HOST="$(get_env_value "DB_HOST")"
    DB_PORT="$(get_env_value "DB_PORT")"
    FRONTEND_SITE_URL="$(get_env_value "FRONTEND_SITE_URL")"
    BACKEND_SITE_URL="$(get_env_value "BACKEND_SITE_URL")"
    BACKEND_HOST_PORT="$(get_env_value "BACKEND_HOST_PORT")"

    : "${DB_NAME:?DB_NAME is required in .env}"
    : "${DB_USER:?DB_USER is required in .env}"
    : "${DB_PASSWORD:?DB_PASSWORD is required in .env}"
    : "${DB_HOST:?DB_HOST is required in .env}"
    DB_PORT="${DB_PORT:-5432}"
    FRONTEND_SITE_URL="${FRONTEND_SITE_URL:-https://lms.dpd.go.id}"
    BACKEND_SITE_URL="${BACKEND_SITE_URL:-https://lms-be.dpd.go.id}"
    BACKEND_HOST_PORT="${BACKEND_HOST_PORT:-8001}"
}

verify_runtime_health() {
    print_step "Verifying backend runtime health"

    if ! docker ps --filter "name=lms_backend" --filter "status=running" --format '{{.Names}}' | grep -q '^lms_backend$'; then
        print_error "Backend container is not running (lms_backend)"
        print_info "Last 80 backend log lines:"
        run_compose logs --tail=80 backend || true
        return 1
    fi

    if ! run_compose exec -T backend python manage.py check > /dev/null 2>&1; then
        print_error "Django system check failed inside backend container"
        print_info "Last 80 backend log lines:"
        run_compose logs --tail=80 backend || true
        return 1
    fi

    local local_health_url="http://127.0.0.1:${BACKEND_HOST_PORT}/api/v1/health/"
    if command -v curl > /dev/null 2>&1; then
        local health_ready=false
        for attempt in $(seq 1 12); do
            if curl -fsS --max-time 10 "$local_health_url" > /dev/null 2>&1; then
                health_ready=true
                break
            fi
            sleep 5
        done
        if [ "$health_ready" != "true" ]; then
            print_error "Local backend health check failed at: $local_health_url"
            print_info "This commonly means reverse proxy upstream port or backend bind mismatch"
            run_compose logs --tail=50 backend || true
            return 1
        fi

        local public_curl_args="--max-time 20"
        if ! curl -fsS -H "Origin: ${FRONTEND_SITE_URL}" --max-time 20 "${BACKEND_SITE_URL}/api/v1/health/" > /dev/null 2>&1; then
            print_warning "Public HTTPS verification failed (likely CA chain on host). Retrying CORS checks with insecure TLS mode."
            public_curl_args="-k --max-time 20"
        fi

        local cors_header
        cors_header="$(curl -sSI ${public_curl_args} -H "Origin: ${FRONTEND_SITE_URL}" "${BACKEND_SITE_URL}/api/v1/health/" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin" {print $2; exit}')"
        if [ "$cors_header" != "$FRONTEND_SITE_URL" ]; then
            print_error "CORS verification failed via public API domain"
            print_info "Expected Access-Control-Allow-Origin: ${FRONTEND_SITE_URL}"
            print_info "Actual Access-Control-Allow-Origin: ${cors_header:-<missing>}"
            print_info "Check reverse proxy (Apache/Nginx) upstream and backend container health"
            return 1
        fi

        # Validate CORS on sync endpoint preflight and non-2xx path.
        local sync_preflight_cors
        sync_preflight_cors="$(curl -sSI ${public_curl_args} -X OPTIONS \
            -H "Origin: ${FRONTEND_SITE_URL}" \
            -H "Access-Control-Request-Method: POST" \
            -H "Access-Control-Request-Headers: authorization,content-type" \
            "${BACKEND_SITE_URL}/api/v1/admin/sync-external-users/" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin" {print $2; exit}')"
        if [ "$sync_preflight_cors" != "$FRONTEND_SITE_URL" ]; then
            print_error "Sync endpoint preflight CORS check failed"
            print_info "Expected Access-Control-Allow-Origin: ${FRONTEND_SITE_URL}"
            print_info "Actual Access-Control-Allow-Origin: ${sync_preflight_cors:-<missing>}"
            return 1
        fi

        local sync_error_path_cors
        sync_error_path_cors="$(curl -sSI ${public_curl_args} -X POST \
            -H "Origin: ${FRONTEND_SITE_URL}" \
            -H "Content-Type: application/json" \
            --data '{}' \
            "${BACKEND_SITE_URL}/api/v1/admin/sync-external-users/" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin" {print $2; exit}')"
        if [ "$sync_error_path_cors" != "$FRONTEND_SITE_URL" ]; then
            print_error "Sync endpoint error-path CORS check failed"
            print_info "Expected Access-Control-Allow-Origin: ${FRONTEND_SITE_URL}"
            print_info "Actual Access-Control-Allow-Origin: ${sync_error_path_cors:-<missing>}"
            return 1
        fi
    else
        print_warning "curl not found; skipped HTTP/CORS runtime verification"
    fi

    print_success "Backend runtime and CORS verification passed"
}

recalculate_rankings() {
    local current_marker=""
    if [ -f "$RANKING_MARKER_FILE" ]; then
        current_marker="$(tr -d '\r\n[:space:]' < "$RANKING_MARKER_FILE" 2>/dev/null || true)"
    fi

    if [ "$FORCE_RECALCULATE_RANKINGS" != "true" ] && [ "$current_marker" = "$RANKING_RULES_VERSION" ]; then
        print_success "Rankings already reconciled for ${RANKING_RULES_VERSION}; skipping (use --recalculate-rankings to force)"
        return 0
    fi

    print_step "Recalculating student & instructor rankings (${RANKING_RULES_VERSION})"

    if run_compose exec -T backend python manage.py update_rankings --recalculate --verbose; then
        mkdir -p "$DEPLOY_STATE_DIR"
        printf '%s\n' "$RANKING_RULES_VERSION" > "$RANKING_MARKER_FILE"
        print_success "Rankings recalculated and marked complete (${RANKING_RULES_VERSION})"
    else
        print_error "Ranking recalculation failed (marker not written; will retry on next deploy)"
        return 1
    fi
}

clear_stale_application_cache() {
    print_step "Clearing stale Redis application & course caches (preserving sessions)"

    if run_compose exec -T backend python manage.py shell -c "from django.core.cache import caches
for alias in ('default', 'course_cache'):
    try:
        caches[alias].clear()
    except Exception as exc:
        print(f'Warning clearing {alias}: {exc}')
print('Cleared caches: default, course_cache')" > /dev/null 2>&1; then
        print_success "Stale Redis application & course caches cleared"
    else
        print_warning "Could not clear Redis application cache via Django (continuing)"
    fi
}

setup_public_stats_cache_and_cron() {
    print_step "Running initial public stats cache warming & checking cron scheduler"

    if run_compose exec -T backend python manage.py refresh_public_stats; then
        print_success "Initial public stats cache warming completed"
    else
        print_warning "Initial public stats cache warming failed (will retry via cron)"
    fi

    # Verify Redis cache backend & X-Cache: HIT on local backend endpoint
    if docker ps --filter "name=lms_redis" --filter "status=running" --format '{{.Names}}' | grep -q '^lms_redis$'; then
        print_success "Redis container (lms_redis) is running"
    else
        print_warning "Redis container (lms_redis) is not running; check caching performance"
    fi

    if command -v curl > /dev/null 2>&1; then
        local stats_xcache
        stats_xcache="$(curl -sSI --max-time 10 "http://127.0.0.1:${BACKEND_HOST_PORT}/api/v1/statistics/public-stats/" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-cache" {print $2; exit}')"
        if [ "$stats_xcache" = "HIT" ]; then
            print_success "Verified /api/v1/statistics/public-stats/ returned X-Cache: HIT"
        else
            print_warning "Expected X-Cache: HIT on public-stats, got: ${stats_xcache:-<missing>}"
        fi
    fi

    # Ensure system cron daemon is running (start/resume if stopped)
    if command -v systemctl > /dev/null 2>&1; then
        if systemctl list-unit-files 2>/dev/null | grep -qE '^cron\.service'; then
            if ! systemctl is-active --quiet cron; then
                print_info "Cron service is inactive; starting cron..."
                sudo systemctl start cron || systemctl start cron || true
            fi
            systemctl enable cron > /dev/null 2>&1 || true
        elif systemctl list-unit-files 2>/dev/null | grep -qE '^crond\.service'; then
            if ! systemctl is-active --quiet crond; then
                print_info "Crond service is inactive; starting crond..."
                sudo systemctl start crond || systemctl start crond || true
            fi
            systemctl enable crond > /dev/null 2>&1 || true
        fi
    elif command -v service > /dev/null 2>&1; then
        if ! service cron status > /dev/null 2>&1; then
            sudo service cron start || service cron start || true
        fi
    fi

    if ! command -v crontab > /dev/null 2>&1; then
        print_warning "crontab command not found; skipped public stats cron setup"
        return 0
    fi

    local docker_bin
    docker_bin="$(command -v docker || echo /usr/bin/docker)"

    ensure_cron_job() {
        local marker="$1"
        local cron_line="$2"
        local label="$3"
        local current_crontab
        current_crontab="$(crontab -l 2>/dev/null || true)"

        if printf '%s\n' "$current_crontab" | grep -qE "^[[:space:]]*[^#].*${marker}"; then
            print_success "${label} cron job is already active; skipping"
        elif printf '%s\n' "$current_crontab" | grep -q "${marker}"; then
            print_info "Found paused/commented ${label} cron job; resuming..."
            local updated_crontab
            updated_crontab="$(printf '%s\n' "$current_crontab" | sed -E "s/^[[:space:]]*#+[[:space:]]*(.*${marker}.*)$/\1/")"
            printf '%s\n' "$updated_crontab" | crontab -
            print_success "${label} cron job resumed"
        else
            print_info "Adding ${label} cron job..."
            if [ -n "$current_crontab" ]; then
                printf '%s\n%s\n' "$current_crontab" "$cron_line" | crontab -
            else
                printf '%s\n' "$cron_line" | crontab -
            fi
            print_success "${label} cron job created"
        fi
    }

    ensure_cron_job \
        "refresh_public_stats" \
        "*/4 * * * * ${docker_bin} exec lms_backend python manage.py refresh_public_stats >/dev/null 2>&1" \
        "Public stats (every 4 minutes)"

    ensure_cron_job \
        "sync_external_users" \
        "0 17 * * * ${docker_bin} exec lms_backend python manage.py sync_external_users >> /var/log/lms_external_user_sync.log 2>&1" \
        "External user sync (00:00 WIB / 17:00 UTC daily)"

    ensure_cron_job \
        "send_idp_reminders" \
        "0 1 * * 1 ${docker_bin} exec lms_backend python manage.py send_idp_reminders >> /var/log/lms_idp_reminders.log 2>&1" \
        "IDP, Quarterly Evaluation, & SE LAN 9/2025 Reminders (Monday 08:00 WIB / 01:00 UTC)"

    ensure_cron_job \
        "send_se_lan_reminders" \
        "30 1 1 * * ${docker_bin} exec lms_backend python manage.py send_idp_reminders --mode se_lan_9_2025 >> /var/log/lms_se_lan_reminders.log 2>&1" \
        "Monthly SE LAN 9/2025 Generic Competency Acceleration Reminders (1st of month 08:30 WIB / 01:30 UTC)"

    # Configure logrotate for /var/log/lms_external_user_sync.log
    if [ -d /etc/logrotate.d ]; then
        local logrotate_file="/etc/logrotate.d/lms-external-user-sync"
        local logrotate_cfg="/var/log/lms_external_user_sync.log {
    weekly
    rotate 4
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}"
        if [ -w /etc/logrotate.d ]; then
            printf '%s\n' "$logrotate_cfg" > "$logrotate_file"
            print_success "Configured logrotate for /var/log/lms_external_user_sync.log"
        elif command -v sudo > /dev/null 2>&1; then
            printf '%s\n' "$logrotate_cfg" | sudo tee "$logrotate_file" > /dev/null 2>&1 && \
                print_success "Configured logrotate for /var/log/lms_external_user_sync.log" || \
                print_warning "Could not write $logrotate_file (insufficient permissions)"
        fi
    fi
}

parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --mode)
                MODE="$2"
                shift 2
                ;;
            --verbose)
                VERBOSE="true"
                shift
                ;;
            --recalculate-rankings)
                FORCE_RECALCULATE_RANKINGS="true"
                shift
                ;;
            --skip-pull)
                SKIP_GIT_PULL="true"
                shift
                ;;
            --help)
                show_help
                exit 0
                ;;
            *)
                print_error "Unknown option: $1"
                show_help
                exit 1
                ;;
        esac
    done
    
    # Validate mode
    case "$MODE" in
        full-clean-build|update-only|update-with-data-refresh)
            ;;
        *)
            print_error "Invalid mode: $MODE"
            show_help
            exit 1
            ;;
    esac
}

check_prerequisites() {
    print_step "Checking prerequisites"
    
    # Check Docker
    if ! command -v docker &> /dev/null; then
        print_error "Docker not installed"
        exit 1
    fi
    print_verbose "✓ Docker installed"
    
    if command -v docker-compose &> /dev/null; then
        COMPOSE_BIN="docker-compose"
    elif docker compose version &> /dev/null; then
        COMPOSE_BIN="docker compose"
    else
        print_error "Docker Compose not installed"
        exit 1
    fi
    print_verbose "✓ Compose command: ${COMPOSE_BIN}"

    if ! command -v git &> /dev/null; then
        print_error "Git not installed"
        exit 1
    fi
    print_verbose "✓ Git installed"
    
    # Check project directory
    if [ ! -f "$DOCKER_COMPOSE_FILE" ]; then
        print_error "docker-compose.yml not found at: $PROJECT_PATH"
        exit 1
    fi
    print_verbose "✓ Project directory found"
    
    # Check if Docker daemon is running
    if ! docker info &> /dev/null; then
        print_error "Docker daemon is not running"
        exit 1
    fi
    print_verbose "✓ Docker daemon running"

    sync_environment_file
    load_environment
    print_verbose "✓ Environment file loaded"

    mkdir -p "$BACKUP_DIR"
    chown 1000:1000 "$BACKUP_DIR" 2>/dev/null || chmod 775 "$BACKUP_DIR" 2>/dev/null || true
    
    print_success "All prerequisites met"
}

_finalize_db_backup() {
    local tmp_sql="$1"
    local err_log="$2"
    if [ -s "$tmp_sql" ]; then
        mv "$tmp_sql" "$DB_BACKUP_FILE"
        rm -f "$err_log"
        chown 1000:1000 "$DB_BACKUP_FILE" 2>/dev/null || chmod 664 "$DB_BACKUP_FILE" 2>/dev/null || true
        DB_BACKUP_CREATED="true"
        print_success "Database backed up to: $DB_BACKUP_FILE"
        print_verbose "Backup size: $(du -h "$DB_BACKUP_FILE" | cut -f1)"
        return 0
    fi
    return 1
}

backup_database() {
    print_step "Backing up production database"
    
    mkdir -p "$BACKUP_DIR"
    chown 1000:1000 "$BACKUP_DIR" 2>/dev/null || chmod 775 "$BACKUP_DIR" 2>/dev/null || true

    local tmp_sql="${DB_BACKUP_FILE}.tmp"
    local err_log="${DB_BACKUP_FILE}.err"
    rm -f "$tmp_sql" "$err_log"

    # 1. Prefer running backend container (has postgresql-client-18 compatible with PG 17.6+ and exact container DB env)
    if docker ps --filter "name=^lms_backend$" --filter "status=running" --format '{{.Names}}' | grep -q '^lms_backend$'; then
        if run_compose exec -T backend sh -c 'PGPASSWORD="$DB_PASSWORD" pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME"' > "$tmp_sql" 2>"$err_log" && _finalize_db_backup "$tmp_sql" "$err_log"; then
            return 0
        fi
        if [ -s "$err_log" ]; then
            print_warning "Container exec pg_dump attempt failed: $(tr '\n' ' ' < "$err_log")"
        fi
        rm -f "$tmp_sql" "$err_log"
    fi

    # 2. Try host pg_dump (if installed and version-compatible with PostgreSQL 17.6)
    if command -v pg_dump >/dev/null 2>&1; then
        local host_db_host="$DB_HOST"
        if [ "$host_db_host" = "host.docker.internal" ]; then
            host_db_host="127.0.0.1"
        fi
        if PGPASSWORD="$DB_PASSWORD" pg_dump -h "$host_db_host" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" > "$tmp_sql" 2>"$err_log" && _finalize_db_backup "$tmp_sql" "$err_log"; then
            return 0
        fi
        if [ -s "$err_log" ]; then
            print_warning "Host pg_dump attempt failed: $(tr '\n' ' ' < "$err_log")"
        fi
        rm -f "$tmp_sql" "$err_log"
    fi

    # 3. Fallback: ephemeral backend container (only if backend image already exists locally, to avoid triggering a pre-pull build)
    if [ -n "$(run_compose images -q backend 2>/dev/null || true)" ]; then
        if run_compose run --rm --no-deps -T --entrypoint "" backend sh -c 'PGPASSWORD="$DB_PASSWORD" pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME"' > "$tmp_sql" 2>"$err_log" && _finalize_db_backup "$tmp_sql" "$err_log"; then
            return 0
        fi
    fi

    print_error "Database backup failed (file kosong atau pg_dump error)"
    if [ -s "$err_log" ]; then
        print_error "$(cat "$err_log")"
    fi
    rm -f "$tmp_sql" "$err_log"
    return 1
}

backup_application() {
    print_step "Backing up application files"
    
    mkdir -p "$BACKUP_DIR"
    chown 1000:1000 "$BACKUP_DIR" 2>/dev/null || chmod 775 "$BACKUP_DIR" 2>/dev/null || true
    
    if tar -czf "${APP_BACKUP_DIR}.tar.gz" \
        --exclude='.git' \
        --exclude='backups' \
        --exclude='node_modules' \
        --exclude='venv' \
        --exclude='__pycache__' \
        --exclude='staticfiles' \
        -C "$(dirname "$PROJECT_PATH")" "$(basename "$PROJECT_PATH")" 2>/dev/null; then
        chown 1000:1000 "${APP_BACKUP_DIR}.tar.gz" 2>/dev/null || chmod 664 "${APP_BACKUP_DIR}.tar.gz" 2>/dev/null || true
        print_success "Application backed up to: ${APP_BACKUP_DIR}.tar.gz"
        print_verbose "Backup size: $(du -h "${APP_BACKUP_DIR}.tar.gz" | cut -f1)"
        return 0
    else
        print_warning "Application backup failed (non-critical, continuing...)"
        return 0
    fi
}

pull_latest_code() {
    if [ "$SKIP_GIT_PULL" = "true" ]; then
        print_info "Skipping git pull (--skip-pull enabled)"
        return 0
    fi

    print_step "Pulling latest code from git"
    
    cd "$PROJECT_PATH"

    local current_branch
    current_branch="$(git branch --show-current)"
    print_verbose "Current branch: ${current_branch}"

    if ! git fetch origin main; then
        print_error "git fetch failed"
        return 1
    fi

    local local_rev remote_rev
    local_rev="$(git rev-parse HEAD)"
    remote_rev="$(git rev-parse origin/main)"

    if [ "$local_rev" = "$remote_rev" ]; then
        if ! git -c core.fileMode=false diff-index --quiet HEAD --; then
            print_warning "Code is already at origin/main (${local_rev:0:7}), but tracked local changes exist:"
            git -c core.fileMode=false diff --name-status HEAD -- || true
            print_warning "Continuing deployment with current working tree..."
        else
            print_success "Code is already up to date (${local_rev:0:7})"
        fi
        return 0
    fi

    # Ignore filemode-only changes (e.g. chmod +x on scripts) when checking for local edits.
    if ! git -c core.fileMode=false diff-index --quiet HEAD --; then
        local stash_name="deploy-auto-stash-${BACKUP_TIMESTAMP}"
        print_warning "Working tree has local tracked changes; stashing as '${stash_name}' before pulling..."
        git -c core.fileMode=false diff --name-status HEAD -- || true
        if ! git -c core.fileMode=false stash push -m "$stash_name"; then
            print_error "Failed to stash local changes before deployment."
            return 1
        fi
        print_info "Local changes saved to git stash (${stash_name})"
    fi

    if ! git -c core.fileMode=false pull --ff-only origin main; then
        print_error "git pull failed (non fast-forward or local conflict)"
        return 1
    fi

    print_success "Code pulled successfully"
}

deploy_full_clean_build() {
    print_header "DEPLOYMENT MODE: Full Clean Build"
    print_warning "This will:"
    print_warning "  - Stop all containers"
    print_warning "  - Remove containers and volumes (DATA WILL BE LOST)"
    print_warning "  - Rebuild Docker images from scratch"
    print_warning "  - Reinitialize database"
    print_warning ""
    
    read -p "Press Enter to continue or Ctrl+C to cancel: "
    
    # Backup first (allow full-clean-build to continue on a fresh server with no DB yet)
    backup_database || print_warning "Database backup failed or skipped (continuing full clean build)"
    backup_application
    
    # Execute deployment
    print_step "Executing full clean build"
    
    cd "$PROJECT_PATH"
    
    print_verbose "Stopping containers..."
    run_compose down -v 2>/dev/null || true
    rm -rf "$DEPLOY_STATE_DIR"/*
    
    print_verbose "Pulling latest code..."
    pull_latest_code
    
    print_verbose "Building images from scratch..."
    run_compose build --no-cache 2>&1 | tail -20
    
    print_verbose "Starting containers..."
    run_compose up -d 2>&1 | tail -5
    
    print_verbose "Waiting for services (30 seconds)..."
    sleep 30

    print_verbose "Running migrations..."
    run_compose exec -T backend python manage.py migrate --noinput 2>&1 | tail -10
    run_corpu_and_data_seeds
    print_verbose "Indexing Manta AI RAG content..."
    run_compose exec -T backend python manage.py index_course_rag 2>&1 | tail -10 || true

    print_verbose "Container status:"
    run_compose ps
    
    print_success "Full clean build deployment completed"
    return 0
}

deploy_update_only() {
    print_header "DEPLOYMENT MODE: Update Only"
    print_info "This will:"
    print_info "  - Pull latest code from git"
    print_info "  - Rebuild Docker images with cache"
    print_info "  - Restart containers"
    print_info "  - Keep existing data"
    print_info ""
    
    # Execute deployment
    print_step "Executing update deployment"
    
    cd "$PROJECT_PATH"
    
    print_verbose "Pulling latest code..."
    pull_latest_code
    
    print_verbose "Building images with cache..."
    run_compose build 2>&1 | tail -20
    
    print_verbose "Restarting containers..."
    run_compose down
    run_compose up -d
    
    print_verbose "Waiting for services (20 seconds)..."
    sleep 20
    
    print_verbose "Running migrations..."
    run_compose exec -T backend python manage.py migrate --noinput
    run_corpu_and_data_seeds
    print_verbose "Indexing Manta AI RAG content..."
    run_compose exec -T backend python manage.py index_course_rag || true
    
    print_verbose "Container status:"
    run_compose ps
    
    print_success "Update deployment completed"
    return 0
}

run_corpu_and_data_seeds() {
    if [ -f "$HCDP_SEED_MARKER_FILE" ] && [ "$(cat "$HCDP_SEED_MARKER_FILE" 2>/dev/null || true)" = "$HCDP_SEED_VERSION" ]; then
        print_success "Official HCDP & Renstra seed (${HCDP_SEED_VERSION}) already applied; skipping"
    else
        print_verbose "Seeding official Persesjen HCDP 2025-2029 & Renstra 2025-2029 data..."
        if run_compose exec -T backend python manage.py seed_official_hcdp_renstra 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$HCDP_SEED_VERSION" > "$HCDP_SEED_MARKER_FILE"
        else
            print_warning "Official HCDP/Renstra seeding encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$SKJ_SEED_MARKER_FILE" ] && [ "$(cat "$SKJ_SEED_MARKER_FILE" 2>/dev/null || true)" = "$SKJ_SEED_VERSION" ]; then
        print_success "Official SKJ Persesjen 5/2023 seed (${SKJ_SEED_VERSION}) already applied; skipping"
    else
        print_verbose "Seeding official Persesjen 5/2023 SKJ (Kamus Kompetensi & Standar Jabatan)..."
        if run_compose exec -T backend python manage.py seed_official_skj --skip-if-seeded 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$SKJ_SEED_VERSION" > "$SKJ_SEED_MARKER_FILE"
        else
            print_warning "Official SKJ seeding encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$RUMPUN_SEED_MARKER_FILE" ] && [ "$(cat "$RUMPUN_SEED_MARKER_FILE" 2>/dev/null || true)" = "$RUMPUN_SEED_VERSION" ]; then
        print_success "Official 7 Rumpun & SKJ Position mapping (${RUMPUN_SEED_VERSION}) already applied; skipping"
    else
        print_verbose "Reorganizing 7 Rumpun Jabatan & syncing active Setjen DPD RI positions..."
        if run_compose exec -T backend python manage.py reorganize_skj_rumpun --skip-if-seeded 2>&1 | tail -15; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$RUMPUN_SEED_VERSION" > "$RUMPUN_SEED_MARKER_FILE"
        else
            print_warning "Rumpun reorganization encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$UNOR_INDUK_MARKER_FILE" ] && [ "$(cat "$UNOR_INDUK_MARKER_FILE" 2>/dev/null || true)" = "$UNOR_INDUK_VERSION" ]; then
        print_success "Internal Unor Induk backfill (${UNOR_INDUK_VERSION}) already applied; skipping"
    else
        print_verbose "Backfilling Unit Organisasi Induk (unor_induk_nama) for internal DPD RI users..."
        if run_compose exec -T backend python manage.py backfill_unor_induk 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$UNOR_INDUK_VERSION" > "$UNOR_INDUK_MARKER_FILE"
        else
            print_warning "Internal Unor Induk backfill encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$SOTK_HIERARCHY_MARKER_FILE" ] && [ "$(cat "$SOTK_HIERARCHY_MARKER_FILE" 2>/dev/null || true)" = "$SOTK_HIERARCHY_VERSION" ]; then
        print_success "SOTK OrganizationUnit hierarchy sync (${SOTK_HIERARCHY_VERSION}) already applied; skipping"
    else
        print_verbose "Syncing SOTK OrganizationUnit parent hierarchy..."
        if run_compose exec -T backend python manage.py sync_sotk_hierarchy 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$SOTK_HIERARCHY_VERSION" > "$SOTK_HIERARCHY_MARKER_FILE"
        else
            print_warning "SOTK hierarchy sync encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$HCDP_FORUM_SEED_MARKER_FILE" ] && [ "$(cat "$HCDP_FORUM_SEED_MARKER_FILE" 2>/dev/null || true)" = "$HCDP_FORUM_SEED_VERSION" ]; then
        print_success "HCDP Forum Topics auto-generation (${HCDP_FORUM_SEED_VERSION}) already applied; skipping"
    else
        print_verbose "Generating & linking Forum Topics for HCDP programs..."
        if run_compose exec -T backend python manage.py generate_hcdp_forum_topics --skip-if-seeded 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$HCDP_FORUM_SEED_VERSION" > "$HCDP_FORUM_SEED_MARKER_FILE"
        else
            print_warning "HCDP Forum Topics generation encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$MANTATYPE_CORPU_MARKER_FILE" ] && [ "$(cat "$MANTATYPE_CORPU_MARKER_FILE" 2>/dev/null || true)" = "$MANTATYPE_CORPU_VERSION" ]; then
        print_success "MantaType Corpu vocabulary seed (${MANTATYPE_CORPU_VERSION}) already applied; skipping"
    else
        print_verbose "Seeding MantaType Corpu/IDP/RAP/HCDP vocabulary..."
        if run_compose exec -T backend python manage.py seed_corpu_mantatype_words 2>&1 | tail -10; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$MANTATYPE_CORPU_VERSION" > "$MANTATYPE_CORPU_MARKER_FILE"
        else
            print_warning "MantaType Corpu vocabulary seed encountered a warning (continuing deployment)"
        fi
    fi
    if [ -f "$SEARCH_CLEANUP_MARKER_FILE" ] && [ "$(cat "$SEARCH_CLEANUP_MARKER_FILE" 2>/dev/null || true)" = "$SEARCH_CLEANUP_VERSION" ]; then
        print_success "Search analytics cleanup & ContentGap promotion (${SEARCH_CLEANUP_VERSION}) already applied; skipping"
    else
        print_verbose "Promoting valid 0-result searches to ContentGap & cleaning SearchAnalytics..."
        if run_compose exec -T backend python manage.py cleanup_search_analytics 2>&1 | tail -15; then
            mkdir -p "$DEPLOY_STATE_DIR"
            printf '%s\n' "$SEARCH_CLEANUP_VERSION" > "$SEARCH_CLEANUP_MARKER_FILE"
        else
            print_warning "Search analytics cleanup encountered a warning (continuing deployment)"
        fi
    fi
}

deploy_update_with_data_refresh() {
    print_header "DEPLOYMENT MODE: Update with Data Refresh"
    print_info "This will:"
    print_info "  - Backup current database"
    print_info "  - Pull latest code from git"
    print_info "  - Rebuild Docker images"
    print_info "  - Restart containers"
    print_info "  - Run database migrations"
    print_info ""
    
    # Backup first (allow full-clean-build to continue on a fresh server with no DB yet)
    backup_database || print_warning "Database backup failed or skipped (continuing full clean build)"
    backup_application
    
    # Execute deployment
    print_step "Executing update with data refresh"
    
    cd "$PROJECT_PATH"
    
    print_verbose "Pulling latest code..."
    pull_latest_code
    
    print_verbose "Building images..."
    run_compose build 2>&1 | tail -20
    
    print_verbose "Restarting containers..."
    run_compose down
    run_compose up -d
    
    print_verbose "Waiting for database (15 seconds)..."
    sleep 15
    
    print_verbose "Running migrations..."
    run_compose exec -T backend python manage.py migrate --noinput 2>&1 | tail -10
    run_corpu_and_data_seeds
    print_verbose "Indexing Manta AI RAG content..."
    run_compose exec -T backend python manage.py index_course_rag 2>&1 | tail -10 || true
    
    print_verbose "Cleaning up search analytics & refreshing trending cache..."
    run_compose exec -T backend python manage.py cleanup_search_analytics 2>&1 | tail -15
    
    print_verbose "Initializing default users..."
    run_compose exec -T backend python manage.py init_db --skip-if-exists 2>&1 | tail -5
    
    print_verbose "Collecting static files..."
    run_compose exec -T backend python manage.py collectstatic --noinput --clear 2>&1 | tail -5
    
    print_verbose "Container status:"
    run_compose ps
    
    print_success "Update with data refresh deployment completed"
    return 0
}

show_deployment_info() {
    print_header "Deployment Complete!"
    
    print_info "Application is now running on this server:"
    print_info "  Frontend:  https://lms.dpd.go.id"
    print_info "  Backend API: https://lms-be.dpd.go.id/api/v1/"
    print_info "  Admin Panel: https://lms-be.dpd.go.id/admin/"
    print_info "  API Docs: https://lms-be.dpd.go.id/api/v1/swagger/"
    print_info ""
    print_info "Database and backups:"
    print_info "  Backups location: ${BACKUP_DIR}"
    if [ "$DB_BACKUP_CREATED" = "true" ]; then
        print_info "  Latest DB backup: ${DB_BACKUP_FILE}"
    else
        print_info "  Latest DB backup: (not created in this run)"
    fi
    print_info ""
    print_info "Useful commands:"
    print_info "  View logs: ${COMPOSE_BIN} logs -f"
    print_info "  Container status: ${COMPOSE_BIN} ps"
    print_info "  Restart backend: ${COMPOSE_BIN} restart backend"
    print_info "  Database shell: docker exec -it lms_backend psql -U postgres -d lmsdb"
    print_info ""
    print_info "Project directory:"
    print_info "  ${PROJECT_PATH}"
}

# ════════════════════════════════════════════════════════════════════════════
# Main Execution
# ════════════════════════════════════════════════════════════════════════════

main() {
    parse_arguments "$@"
    
    if [ -z "$MODE" ]; then
        print_error "Mode is required"
        show_help
        exit 1
    fi
    
    print_header "LMSetjen DPD RI - Server Deployment"
    print_info "Mode: $MODE"
    print_info "Project Path: $PROJECT_PATH"
    print_info ""
    
    # Check prerequisites
    if ! check_prerequisites; then
        exit 1
    fi
    
    # Execute deployment based on mode (do not wrap in `|| exit 1` so `set -e` remains active inside functions)
    case "$MODE" in
        full-clean-build)
            deploy_full_clean_build
            ;;
        update-only)
            deploy_update_only
            ;;
        update-with-data-refresh)
            deploy_update_with_data_refresh
            ;;
    esac

    verify_runtime_health || exit 1
    recalculate_rankings || exit 1
    clear_stale_application_cache
    setup_public_stats_cache_and_cron
    
    show_deployment_info
    print_success "All deployment steps completed successfully"
    print_success "Finished Build Application"
}

# Run main function
main "$@"
