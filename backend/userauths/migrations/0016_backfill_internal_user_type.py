# Generated manually to backfill user_type='INTERNAL' and is_internal=True
# for existing synced / internal DPD RI users created before migration 0014.

from django.db import migrations
from django.db.models import Q


def backfill_internal_users(apps, schema_editor):
    User = apps.get_model('userauths', 'User')
    Profile = apps.get_model('userauths', 'Profile')

    internal_q = (
        Q(is_internal=True)
        | (Q(external_id__isnull=False) & ~Q(external_id=''))
        | Q(last_sync_date__isnull=False)
    )

    internal_user_ids = list(
        User.objects.filter(internal_q).values_list('id', flat=True)
    )

    if internal_user_ids:
        User.objects.filter(id__in=internal_user_ids).filter(
            Q(is_internal=False) | ~Q(user_type='INTERNAL')
        ).update(is_internal=True, user_type='INTERNAL')

        Profile.objects.filter(user_id__in=internal_user_ids).exclude(
            user_type='INTERNAL'
        ).update(user_type='INTERNAL')


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('userauths', '0015_profile_external_avatar_profile_unor_id_and_more'),
    ]

    operations = [
        migrations.RunPython(backfill_internal_users, noop_reverse),
    ]
