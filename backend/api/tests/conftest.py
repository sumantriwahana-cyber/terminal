import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("SECRET_KEY", "test-secret-for-unit-tests-only-0123456789")
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_quantum.db")
