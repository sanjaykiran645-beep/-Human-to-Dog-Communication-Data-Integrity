import pytest

# Skip all tests in this file as they depend on removed auth routes and email fields.
pytestmark = pytest.mark.skip(reason="Auth routes removed; tests not applicable")
