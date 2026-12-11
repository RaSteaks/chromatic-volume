"""Bake ACES 2.0 Output Transform reference values from OpenColorIO.

Run with the pinned reference environment (see docs/COLOR-SCIENCE.md):

    REFERENCE_PYTHON=/path/to/python npm run generate:figure-data

Outputs
-------
tests/reference/aces2.json
    sRGB code values of the ACES 2.0 SDR 100 cd/m² Rec.709 output transform
    (OCIO built-in, independent C++ implementation) for the 9³ tone-mapping
    lattice, a neutral ramp, extreme colours and off-grid exposures. Linear Rec.709 input enters
    ACES2065-1 through OCIO's Bradford AP1 ↔ Rec.709 and ACEScg ↔ ACES2065-1
    built-ins.
src/data/agx-reference.json
    Two independent Blender 4.3.0 AgX swatches, regenerated when
    BLENDER_OCIO_CONFIG points to that release's colormanagement/config.ocio.

The generator never imports website code.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

import PyOpenColorIO as ocio
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = "ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - SDR-100nit-REC709_2.0"

group = ocio.GroupTransform()
group.appendTransform(
    ocio.BuiltinTransform(
        "UTILITY - ACES-AP1_to_LINEAR-REC709_BFD", ocio.TRANSFORM_DIR_INVERSE
    )
)
group.appendTransform(ocio.BuiltinTransform("ACEScg_to_ACES2065-1"))
group.appendTransform(ocio.BuiltinTransform(OUTPUT))
group.appendTransform(ocio.BuiltinTransform("DISPLAY - CIE-XYZ-D65_to_sRGB"))
processor = (
    ocio.Config.CreateRaw()
    .getProcessor(group)
    .getOptimizedCPUProcessor(ocio.OPTIMIZATION_NONE)
)


def srgb(rgb: list[float]) -> list[float]:
    return [round(v, 9) for v in processor.applyRGB([float(v) for v in rgb])]


# Same sampling as the website lattice: r varies fastest, then g, then b.
N, EV, GREY = 9, 6.5, 0.18
level = [GREY * 2 ** (-EV + 2 * EV * i / (N - 1)) for i in range(N)]
lattice = [
    srgb([level[r], level[g], level[b]])
    for b in range(N)
    for g in range(N)
    for r in range(N)
]
neutral_ev = [ev / 4 for ev in range(-40, 33)]
neutral = [srgb([GREY * 2**ev] * 3) for ev in neutral_ev]
extreme_inputs = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
    [0, 1, 1],
    [1, 0, 1],
    [10, 0.1, 0.1],
    [0.1, 0.1, 10],
    [50, 50, 0.5],
    [-0.05, 0.3, 0.8],
    [2, -0.1, 0.05],
    [0, 0, 0],
]
extremes = [{"input": rgb, "srgb": srgb(rgb)} for rgb in extreme_inputs]
# Continuous exposures include nearly adjacent corner hues in the gamut table.
# Keep the audited seed so changes must also preserve accuracy between grid nodes.
seed = 20261211
off_grid_inputs = GREY * 2 ** np.random.default_rng(seed).uniform(-EV, EV, (2048, 3))
off_grid = [{"input": rgb, "srgb": srgb(rgb)} for rgb in off_grid_inputs.tolist()]

path = ROOT / "tests" / "reference" / "aces2.json"
path.write_text(
    json.dumps(
        {
            "engine": "OpenColorIO",
            "version": ocio.__version__,
            "transform": OUTPUT,
            "lattice": {"n": N, "ev": EV, "grey": GREY, "srgb": lattice},
            "neutral": {"ev": neutral_ev, "srgb": neutral},
            "extremes": extremes,
            "offGrid": {"seed": seed, "cases": off_grid},
        },
        separators=(",", ":"),
        allow_nan=False,
    )
    + "\n"
)
print("python", sys.version.split()[0], "OpenColorIO", ocio.__version__, path)

# Optional because the complete Blender distribution is not needed to build
# the site. Identify the exact reference assets before labelling these samples.
if config_path := os.environ.get("BLENDER_OCIO_CONFIG"):
    config = Path(config_path)
    for file, expected in [
        (config, "8294de7b878c8978608aa4a4a2e3d83e9e803c4147c6e56719a46526e3fbdc31"),
        (config.parent / "luts/AgX_Base_sRGB.cube", "e707a36f3e90ee79bc342332febf91334c02ce3974cac700ece00ca9d4507491"),
        (config.parent / "luts/xyz_E_to_D65.spimtx", "24c1d78b42022f9a996b0f568b3fd6ceadb70a41e58520bc720fd618559c5301"),
    ]:
        if hashlib.sha256(file.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != expected:
            raise ValueError(f"Unexpected Blender 4.3.0 reference asset: {file}")
    view = ocio.Config.CreateFromFile(str(config)).getProcessor(
        "Linear Rec.709", "sRGB", "AgX", ocio.TRANSFORM_DIR_FORWARD
    ).getOptimizedCPUProcessor(ocio.OPTIMIZATION_NONE)
    blue_node = [0, 3, 5]
    example = {
        "blender": "4.3.0", "display": "sRGB", "view": "AgX",
        "grey": view.applyRGB([GREY] * 3),
        "blueNode": blue_node,
        "blue": view.applyRGB([level[i] for i in blue_node]),
    }
    path = ROOT / "src/data/agx-reference.json"
    path.write_text(json.dumps(example, separators=(",", ":"), allow_nan=False) + "\n")
    print("Blender", example["blender"], "AgX / sRGB", path)
