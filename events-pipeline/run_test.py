"""Backwards-compatible shim for `python run_test.py` (delegates to run_pipeline.py)."""

from run_pipeline import main

if __name__ == "__main__":
    main()
