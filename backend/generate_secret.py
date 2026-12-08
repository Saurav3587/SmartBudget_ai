#!/usr/bin/env python3
"""
Generate a cryptographically secure SECRET_KEY for SmartBudget AI.
Run this script and add the output to your backend/.env file.
"""
import secrets
import sys

def generate_secret_key(length: int = 64) -> str:
    """Generate a URL-safe random string suitable for JWT signing."""
    return secrets.token_urlsafe(length)

if __name__ == "__main__":
    key = generate_secret_key()
    print(key)

    # Also show how to add to .env
    print("\n# Add this to backend/.env:")
    print(f"SECRET_KEY={key}")

    # Optionally write to .env if it exists
    if len(sys.argv) > 1 and sys.argv[1] == "--write":
        env_path = "D:/SmartBudget_ai/backend/.env"
        try:
            with open(env_path, "a") as f:
                f.write(f"\nSECRET_KEY={key}\n")
            print(f"\n✓ Written to {env_path}")
        except Exception as e:
            print(f"\n✗ Could not write to .env: {e}")