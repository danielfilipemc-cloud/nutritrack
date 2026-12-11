import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location('backup', Path(__file__).resolve().parents[1] / 'scripts/staging-private-backup.py')
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


def environment(tmp):
    # Keep only OS runtime variables needed by native tools, never inherited credentials.
    runtime = {k: v for k, v in os.environ.items() if k.upper() in {
        'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'TEMP', 'TMP', 'COMSPEC',
        'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOME', 'PATHEXT'}}
    return {**runtime, 'GITHUB_ACTIONS': 'true', 'GITHUB_REPOSITORY': backup.REPOSITORY, 'GITHUB_REF': backup.BRANCH,
            'GITHUB_EVENT_NAME': 'push', 'GITHUB_SHA': 'a' * 40, 'AURA_BACKUP_APPROVED_SHA': 'a' * 40,
            'AURA_STAGING_DB_PASSWORD': 'fictional-db-password', 'AURA_BACKUP_PASSPHRASE': 'fictional-test-key-' + 'x' * 40,
            'RUNNER_TEMP': tmp, 'PATH': os.environ['PATH']}


class BackupTests(unittest.TestCase):
    def test_rejects_other_repository_refs_events_missing_secret_and_unapproved_code(self):
        env = environment('/tmp')
        backup.guard(env)
        for key, values in {'GITHUB_REF': ['refs/heads/main', 'refs/heads/integration/aura-staging', 'refs/pull/71/merge'],
                            'GITHUB_REPOSITORY': ['foreign/nutritrack'], 'GITHUB_EVENT_NAME': ['pull_request', 'workflow_dispatch'],
                            'AURA_BACKUP_APPROVED_SHA': ['', 'b' * 40], 'AURA_BACKUP_PASSPHRASE': ['', env['AURA_STAGING_DB_PASSWORD']],
                            'AURA_STAGING_DB_PASSWORD': ['', 'bad\npassword']}.items():
            for value in values:
                with self.assertRaises(ValueError):
                    backup.guard({**env, key: value})

    def test_real_encryption_roundtrip_and_cleanup_with_synthetic_remote_commands(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = environment(tmp)
            original = backup.safe_process
            commands = []

            def synthetic(args, child_env, log, **kwargs):
                if args[0] == 'gpg':
                    self.assertNotIn('PGPASSWORD', child_env)
                    try:
                        return original(args, child_env, log, **kwargs)
                    except RuntimeError as exc:
                        # Only this synthetic fixture may expose bounded GPG diagnostics.
                        # Remote commands above/below are mocked; never change production logging.
                        diagnostics = log.read_text(encoding='utf-8', errors='replace')
                        for key in ('AURA_STAGING_DB_PASSWORD', 'AURA_BACKUP_PASSPHRASE'):
                            diagnostics = diagnostics.replace(env[key], '[redacted]')
                        diagnostics = '\n'.join(line for line in diagnostics.splitlines()
                                                if line.startswith('gpg:'))[-2048:]
                        self.fail('Synthetic GPG encryption failed: ' + (diagnostics or '[no GPG diagnostic]'))
                commands.append(args)
                self.assertEqual(args[:2], ['docker', '--host=unix:///var/run/docker.sock'])
                self.assertNotIn(env['AURA_STAGING_DB_PASSWORD'], ' '.join(args))
                if 'pg_dump' in args:
                    mount = next(a for a in args if a.startswith('type=bind,src=') and a.endswith(',dst=/backup'))
                    root = Path(mount.removeprefix('type=bind,src=').removesuffix(',dst=/backup'))
                    (root / 'staging.dump').write_bytes(b'PGDMP-synthetic-private-data')
                if kwargs.get('output'):
                    output = kwargs['output']
                    output.write_text('170011\n' if 'psql' in args else '-- synthetic metadata\n')

            with patch.dict(os.environ, env, clear=True), patch.object(backup, 'safe_process', synthetic):
                backup.main()
            output = Path(tmp) / 'aura-encrypted-backup'
            self.assertEqual(sorted(p.name for p in output.iterdir()), ['SHA256.txt', 'aura-staging-private-backup.tar.gpg'])
            self.assertFalse(list(Path(tmp).glob('aura-private-*')))
            cipher = output / 'aura-staging-private-backup.tar.gpg'
            self.assertNotIn(b'synthetic-private-data', cipher.read_bytes())
            self.assertEqual((output / 'SHA256.txt').read_text().split(),
                             [hashlib.sha256(cipher.read_bytes()).hexdigest(), cipher.name])
            keyring = Path(tmp) / 'decrypt-keyring'
            keyring.mkdir(mode=0o700)
            crypto_env = {k: v for k, v in env.items() if k not in ('AURA_STAGING_DB_PASSWORD', 'AURA_BACKUP_PASSPHRASE')}
            result = subprocess.run(['gpg', '--batch', '--no-symkey-cache', '--pinentry-mode', 'loopback',
                                     '--homedir', backup.gpg_path(keyring, crypto_env), '--passphrase-fd', '0',
                                     '--decrypt', backup.gpg_path(cipher, crypto_env)],
                                    env=crypto_env, input=(env['AURA_BACKUP_PASSPHRASE'] + '\n').encode(),
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=120)
            with tarfile.open(fileobj=io.BytesIO(result.stdout)) as archive:
                manifest = json.load(archive.extractfile('manifest.json'))
                self.assertFalse(manifest['recoveryVerified'])
                self.assertEqual(manifest['project'], backup.PROJECT)
                self.assertEqual(archive.extractfile('staging.dump').read(), b'PGDMP-synthetic-private-data')
                self.assertEqual(set(manifest['files']), {'staging.dump', 'roles.sql', 'archive-list.txt'})
                for name, digest in manifest['files'].items():
                    self.assertEqual(hashlib.sha256(archive.extractfile(name).read()).hexdigest(), digest)
            remote = [a for a in commands if '--dbname=' + backup.CONNECTION in a]
            self.assertEqual(len(remote), 3)
            self.assertTrue(all('sslmode=verify-full' in ' '.join(a) for a in remote))
            self.assertTrue(all(any(c in a for c in ['psql', 'pg_dump', 'pg_dumpall']) for a in remote))

    def test_partial_ciphertext_and_raw_temporary_files_removed_on_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            def fail(*args, **kwargs):
                raise RuntimeError('synthetic failure')
            with patch.dict(os.environ, environment(tmp), clear=True), patch.object(backup, 'safe_process', fail):
                with self.assertRaises(RuntimeError):
                    backup.main()
            self.assertEqual(list(Path(tmp).iterdir()), [])


if __name__ == '__main__':
    unittest.main()
