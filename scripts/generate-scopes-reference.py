"""Independent BT.2100 PQ, BT.2124 and NCL Y'CbCr vectors from Colour.

Run with the environment pinned in scripts/reference-requirements.txt.
"""

import json
from pathlib import Path

import colour
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
METHOD = "ITU-R BT.2100-2 PQ"  # Same PQ matrices as BT.2100-3 Table 7.
RNG = np.random.default_rng(2124)
BARS = np.vstack([np.eye(3), 1 - np.eye(3)])


def itp_cases():
    levels = [0, 1e-5, 0.005, 0.01, 1, 18, 48, 100, 203, 400, 1000, 4000, 10000]
    nits = np.vstack([
        [[v, v, v] for v in levels],
        *(BARS * v for v in [100, 1000, 10000]),
        10 ** RNG.uniform(-4, 4, (64, 3)),
    ])
    ictcp = colour.RGB_to_ICtCp(nits, method=METHOD)
    decoded = colour.ICtCp_to_RGB(ictcp, method=METHOD)
    # Colour's implementation rescales Ct in-place on views of its arguments.
    delta = colour.difference.delta_E_ITP(ictcp.copy(), np.roll(ictcp, -1, axis=0))
    return [
        dict(rgbNits=rgb.tolist(), ictcp=ip.tolist(), decoded=back.tolist(), deltaToNext=float(d))
        for rgb, ip, back, d in zip(nits, ictcp, decoded, delta)
    ]


def signal_cases(rgb, matrix):
    weights = colour.WEIGHTS_YCBCR[matrix]
    signed = colour.RGB_to_YCbCr(rgb, K=weights, out_range=(0, 1, -0.5, 0.5))

    def raw_codes(legal):
        return colour.RGB_to_YCbCr(
            rgb, K=weights, out_legal=legal, out_bits=10, out_int=True, clamp_int=False,
        )

    return [
        dict(rgb=v.tolist(), ycbcr=y.tolist(), legal=n.tolist(), full=f.tolist())
        for v, y, n, f in zip(rgb, signed, raw_codes(True), raw_codes(False))
    ]


# At full-amplitude BT.2020 yellow, floating-point Cb can land just below
# the half-code tie in Colour 0.4.4. The unit tests check those endpoints
# directly against the nominal peak codes in BT.2100-3 Table 9.
signals = np.vstack([
    [[v, v, v] for v in [-0.1, -0.03, 0, 0.5, 1, 1.04, 1.1]],
    BARS * 0.75,
    RNG.uniform(-0.2, 1.2, (64, 3)),
])
fixture = {
    "engine": f"Colour {colour.__version__}",
    "method": METHOD,
    "itp": itp_cases(),
    "bt709": signal_cases(signals, "ITU-R BT.709"),
    "bt2020": signal_cases(signals, "ITU-R BT.2020"),
}
path = ROOT / "tests/reference/scopes.json"
path.write_text(json.dumps(fixture, separators=(",", ":"), allow_nan=False) + "\n")
print("wrote", path)
