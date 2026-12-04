# vonix-biometrical-verify

Self-hosted KYC/liveness engine — replaces Sumsub/Didit/Ballerine at $0.

## Endpoints

- `GET /health`
- `POST /v1/challenges` — `{videoSeconds, challenge}` → `{challengeId, nonce, expiresAt}`
- `POST /v1/analyze` — document image + 4s selfie video + challenge nonce → `{result: APPROVE|REJECT|REVIEW, scores, receiptId, signature, payload}` (Ed25519-signed when `BIOMETRICAL_VERIFY_SIGNING_KEY` is set)

## Deploy (free tier)

```bash
docker build -t vonix-biometrical-verify services/biometrical-verify
docker run -p 8000:8000 \
  -e BIOMETRICAL_VERIFY_API_KEY=... \
  -e BIOMETRICAL_VERIFY_SIGNING_KEY=<base64 32-byte ed25519 seed> \
  vonix-biometrical-verify
```

Works on Hugging Face Docker Spaces (free CPU) or Oracle Always Free.
Set backend env: `BIOMETRICAL_VERIFY_URL`, `BIOMETRICAL_VERIFY_API_KEY`,
`BIOMETRICAL_VERIFY_PUBLIC_KEY` (matching Ed25519 public key, PEM or
base64 DER).

## Model roadmap (512MB-safe)

Current scaffold performs deterministic checks (magic bytes, nonce,
TIN/plate, blob caps). Plug real models into `analyze()`:

- ID quality/glare/blur: OpenCV Laplacian variance + glare histogram
- Passive anti-spoof: MiniFASNet ONNX (~2MB)
- Active liveness: MediaPipe FaceMesh blink challenge on the 4s video
- Deepfake/tamper: FFT noise analysis on JPEG DCT
- 1:1 match: DeepFace/ArcFace embeddings ( buffalo_l, ~100MB)

Keep the service under 512MB by loading models lazily and capping
concurrency to 1.
