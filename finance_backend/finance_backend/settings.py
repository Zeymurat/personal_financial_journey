"""Django settings for finance_backend project."""

import os
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv
import json
import firebase_admin
from firebase_admin import credentials, firestore, auth

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
# Kök repo .env (finance/.env) — manage.py finance_backend/ içinden çalışsa da yüklensin
load_dotenv(BASE_DIR.parent / '.env')
load_dotenv(BASE_DIR / '.env')  # varsa backend override

# --- GÜVENLİK AYARLARI ---
DEBUG = os.getenv('DEBUG', 'False').lower() == 'true'
_secret = os.getenv('DJANGO_SECRET_KEY', '').strip()
if _secret:
    SECRET_KEY = _secret
elif DEBUG:
    SECRET_KEY = 'django-insecure-dev-only-not-for-production'
else:
    from django.core.exceptions import ImproperlyConfigured

    raise ImproperlyConfigured(
        'DJANGO_SECRET_KEY must be set in the environment when DEBUG=False.'
    )

ALLOWED_HOSTS = [
    h.strip()
    for h in os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
    if h.strip()
]
APPEND_SLASH = False

# --- CORS / CSRF trusted frontends (mobil native Origin göndermez; CORS tarayıcı içindir) ---
_DEFAULT_FRONTEND_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'https://zeynelcmurat.com',
    'https://www.zeynelcmurat.com',
    'https://finance.zeynelcmurat.com',
    'https://www.finance.zeynelcmurat.com',
    'https://personal-financial-journey.onrender.com',
    'https://personal-financial-journey-1.onrender.com',
]
_cors_extra = os.getenv('CORS_ALLOWED_ORIGINS_EXTRA', '') or os.getenv(
    'CSRF_TRUSTED_ORIGINS_EXTRA', ''
)
_FRONTEND_ORIGINS = list(_DEFAULT_FRONTEND_ORIGINS)
if _cors_extra.strip():
    _FRONTEND_ORIGINS.extend(
        [o.strip() for o in _cors_extra.split(',') if o.strip()]
    )

CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = _FRONTEND_ORIGINS
CORS_ALLOW_CREDENTIALS = True
CORS_PREFLIGHT_MAX_AGE = 86400
CORS_ALLOW_HEADERS = [
    'accept',
    'accept-encoding',
    'authorization',
    'content-type',
    'dnt',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
    'x-finance-client',
]
CORS_ALLOW_METHODS = [
    'DELETE',
    'GET',
    'OPTIONS',
    'PATCH',
    'POST',
    'PUT',
]

# --- CSRF AYARLARI ---
CSRF_TRUSTED_ORIGINS = list(_FRONTEND_ORIGINS)
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SECURE = False
CSRF_USE_SESSIONS = False
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_HEADER_NAME = 'HTTP_X_CSRFTOKEN'
CSRF_COOKIE_NAME = 'csrftoken'

# --- UYGULAMA TANIMLAMA ---
INSTALLED_APPS = [
    'corsheaders',
    'rest_framework',
    'users',
    'currencies',
    'django.contrib.contenttypes',
    'django.contrib.auth',
]

# --- ORTA KATMAN YAZILIMLARI (MIDDLEWARE) ---
MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'finance_backend.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
            ],
        },
    },
]

# --- ULUSLARARASILAŞMA AYARLARI ---
LANGUAGE_CODE = 'tr-tr'
TIME_ZONE = 'Europe/Istanbul'
USE_I18N = True
USE_L10N = True
USE_TZ = True

# --- STATİK VE MEDYA DOSYALARI ---
STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')
MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')

# --- REST FRAMEWORK AYARLARI ---
REST_FRAMEWORK = {
    'DEFAULT_PARSER_CLASSES': [
        'rest_framework.parsers.JSONParser',
    ],
    # Anonim / bilinmeyen istemci: 100/dk.
    # Trusted first-party (Origin allowlist veya X-Finance-Client + auth) muaf —
    # bkz. finance_backend.throttling.is_trusted_first_party
    'DEFAULT_THROTTLE_CLASSES': [
        'finance_backend.throttling.GlobalRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'global': '100/minute',
    },
}

# --- LOGGING (Render / local stdout) ---
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'simple': {
            'format': '[{levelname}] {asctime} {name}: {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'simple',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    },
    'loggers': {
        'django.request': {
            'handlers': ['console'],
            'level': 'WARNING',
            'propagate': False,
        },
        'currencies': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
        'users': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}

# --- FIREBASE AYARLARI VE BAŞLATMA ---
import logging as _logging

_settings_logger = _logging.getLogger(__name__)

FIREBASE_CONFIG = {
    "apiKey": os.getenv("FIREBASE_API_KEY", ""),
    "authDomain": os.getenv("FIREBASE_AUTH_DOMAIN", ""),
    "projectId": os.getenv("FIREBASE_PROJECT_ID", ""),
    "storageBucket": os.getenv("FIREBASE_STORAGE_BUCKET", ""),
    "messagingSenderId": os.getenv("FIREBASE_MESSAGING_SENDER_ID", ""),
    "appId": os.getenv("FIREBASE_APP_ID", ""),
}

FIREBASE_CREDENTIALS_JSON = os.getenv('FIREBASE_CREDENTIALS_JSON')
FIREBASE_CREDENTIALS = json.loads(FIREBASE_CREDENTIALS_JSON) if FIREBASE_CREDENTIALS_JSON else {}

FIREBASE_CREDENTIALS_MISSING = not all([
    FIREBASE_CREDENTIALS.get("private_key"),
    FIREBASE_CREDENTIALS.get("client_email"),
    FIREBASE_CREDENTIALS.get("project_id")
])

if not FIREBASE_CREDENTIALS_MISSING and not firebase_admin._apps:
    try:
        cred = credentials.Certificate(FIREBASE_CREDENTIALS)
        firebase_admin.initialize_app(cred)
        _settings_logger.info("Firebase Admin SDK başarıyla başlatıldı")
        FIRESTORE_DB = firestore.client()
    except Exception as e:
        _settings_logger.error("Firebase Admin SDK başlatılamadı: %s", e)
        FIRESTORE_DB = None
else:
    if FIREBASE_CREDENTIALS_MISSING:
        _settings_logger.warning(
            "Firebase kimlik bilgileri eksik. Lütfen .env dosyanızı kontrol edin."
        )
    FIRESTORE_DB = None

# --- ÜRETİM ORTAMI GÜVENLİK AYARLARI ---
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = False
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    CSRF_COOKIE_HTTPONLY = True
    SECURE_BROWSER_XSS_FILTER = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = 'DENY'
