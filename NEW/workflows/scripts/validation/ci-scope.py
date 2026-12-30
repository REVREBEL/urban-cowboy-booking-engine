"""Conservative PR scope: only known presentation-only paths skip integration and D1 checks."""
import os
import subprocess


def presentation_only(path):
    return path.endswith('.css') and path.startswith(('NEW/booking-app/src/', 'NEW/admin-app/', 'NEW/docs-apps/src/'))


def classify(paths):
    # Unknown paths, mixed changes and empty diffs retain comprehensive validation.
    full = not paths or not all(presentation_only(path) for path in paths)
    return full, full


def main():
    base, head = os.environ.get('BASE'), os.environ.get('HEAD')
    full, database = True, True
    if os.environ.get('GITHUB_EVENT_NAME') == 'pull_request' and base and head:
        try:
            raw = subprocess.check_output(['git', 'diff', '--no-renames', '--name-only', '-z', f'{base}...{head}'])
            full, database = classify([os.fsdecode(p) for p in raw.split(b'\0') if p])
        except subprocess.CalledProcessError:
            pass
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        output.write(f'full={str(full).lower()}\ndatabase={str(database).lower()}\n')


if __name__ == '__main__':
    main()
