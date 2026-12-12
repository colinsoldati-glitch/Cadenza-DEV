"""Utilities for Cadenza UI simulations. No connection to the DEV project."""
import base64
import os
import re
from pathlib import Path


def launch_chromium(playwright):
    # Use Playwright on macOS, Windows and Linux, with an optional system path.
    executable = os.environ.get('CADENZA_CHROMIUM')
    if not executable and not Path(playwright.chromium.executable_path).exists():
        for binary in ['/usr/lib/chromium/chromium', '/usr/bin/google-chrome']:
            if Path(binary).is_file():
                executable = binary
                break
    return playwright.chromium.launch(executable_path=executable, headless=True,
                                      args=['--disable-dev-shm-usage'], timeout=15000)


def fixture_html(root):
    """Embed the real assets so that widths and wrapping use Cadenza's fonts."""
    def embed(match):
        asset = root / match[1]
        mime = 'font/woff' if asset.suffix == '.woff' else 'image/svg+xml'
        return 'url("data:' + mime + ';base64,' + base64.b64encode(asset.read_bytes()).decode() + '")'
    css = re.sub(r'url\("([.]/(?:assets|site)/[^"]+)"\)', embed, (root / 'styles.css').read_text())
    html = (root / 'app/index.html').read_text()
    html = re.sub(r'<script\b[^>]*>.*?</script>', '', html, flags=re.S)
    html = re.sub(r'<link rel="(preload|manifest|icon)"[^>]+>|<base href="\.\./" />', '', html)
    return html.replace('<link rel="stylesheet" href="./styles.css" />','<style>' + css + '</style>')
