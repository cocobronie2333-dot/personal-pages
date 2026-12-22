# personal-pages

Client-side encrypted static vault hosted on GitHub Pages.

- **Encryption**: PBKDF2-HMAC-SHA256 (600,000 iterations) + AES-256-GCM (Web Crypto API)
- **Zero-metadata**: Plaintext HTML stays locally inside gitignored `private_src/`; only opaque ciphertext payloads are committed under `docs/`.

## Usage (Windows PowerShell)

1. Put any standalone `.html` file inside `private_src/`.
2. Run:
   ```powershell
   .\publish.ps1
   ```
3. Enter your vault passphrase locally (never stored on disk or in git). The script encrypts all pages in `private_src/`, updates `docs/`, commits ciphertext only, and pushes to GitHub Pages.
