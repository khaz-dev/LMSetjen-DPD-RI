from django.apps import AppConfig


class CorpuConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'corpu'
    verbose_name = 'ASN Corporate University (IDP & HCDP)'

    def ready(self):
        import corpu.signals  # noqa: F401
