"""Fractional indexing: string keys that sort between any two neighbours, so moving an item
only rewrites that item's key.

Keys use the digits 0-9A-Za-z (ASCII order) and never end in "0", which keeps a key
strictly between two neighbours always possible.
"""

DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_BASE = len(DIGITS)
_MID = DIGITS[_BASE // 2]


def _digit(key: str, i: int, default: int) -> int:
    return DIGITS.index(key[i]) if i < len(key) else default


def key_between(before: str | None, after: str | None) -> str:
    """A key that sorts after `before` and before `after` (either may be None for an end)."""
    if before is not None and after is not None and not before < after:
        raise ValueError(f"{before!r} must sort before {after!r}")
    if before is None and after is None:
        return first_key()
    lo = before or ""
    hi = after
    result = []
    i = 0
    while True:
        low = _digit(lo, i, 0)
        high = _digit(hi, i, _BASE) if hi is not None else _BASE
        if high - low > 1:
            # Appending (no upper bound) or prepending (no lower bound) steps by one digit, so
            # long runs of new items at either end keep keys short; inserts between two
            # neighbours take the midpoint.
            if hi is None and before is None:
                # Prepending, and already below `after` at an earlier digit: take the top digit.
                pick = _BASE - 1
            elif hi is None:
                pick = low + 1
            elif before is None:
                pick = high - 1
            else:
                pick = (low + high) // 2
            result.append(DIGITS[pick])
            return "".join(result)
        # No room at this position: keep the lower digit and look further right.
        result.append(DIGITS[low])
        if hi is not None and low < high:
            # From here on we're already below `hi`, so the upper bound is open.
            hi = None
        i += 1


def first_key() -> str:
    return _MID
