"""Bake ACES 2.0 gamut parameters and independent monitor regression data.

Run with the Python environment pinned by scripts/reference-requirements.txt.
The browser consumes only the fitted hull coefficients. The test fixture uses
OpenColorIO's C++ CPU transforms and Colour's independent display decoders.
"""

from __future__ import annotations

import json
import warnings
from pathlib import Path

import numpy as np
import PyOpenColorIO as ocio

with warnings.catch_warnings():
    warnings.filterwarnings("ignore", message='"Matplotlib" related API features are not available.*')
    import colour

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ocio.Config.CreateRaw()
OUTPUT = "ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - {}_2.0"
DISPLAY = "DISPLAY - CIE-XYZ-D65_to_{}"
PRESETS = {
    "rec709": ("SDR-100nit-REC709", "REC.1886-REC.709"),
    "p3-d65": ("SDR-100nit-P3-D65", "G2.6-P3-D65"),
    "p3-dci": ("SDR-100nit-P3-D65", "G2.6-P3-DCI-BFD"),
    "dci-xyz": ("SDR-100nit-P3-D65", "DCDM-D65"),
    "pq-1000": ("HDR-1000nit-P3-D65", "REC.2100-PQ"),
    "pq-4000": ("HDR-4000nit-P3-D65", "REC.2100-PQ"),
    "hlg-1000": ("HDR-1000nit-P3-D65", "REC.2100-HLG-1000nit"),
    "pq-1000-2020": ("HDR-1000nit-REC2020", "REC.2100-PQ"),
    "pq-4000-2020": ("HDR-4000nit-REC2020", "REC.2100-PQ"),
}


def write(name, data):
    path = ROOT / name
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")
    print("wrote", path)


def cusps(view):
    # The core JMh calculation is analytic. OCIO fits upper-hull exponents
    # for each gamut and peak using the corresponding cusp coordinates.
    processor = CONFIG.getProcessor(ocio.BuiltinTransform(OUTPUT.format(view)))
    shader = ocio.GpuShaderDesc.CreateShaderDesc()
    shader.setLanguage(ocio.GPU_LANGUAGE_GLSL_4_0)
    processor.getOptimizedGPUProcessor(ocio.OPTIMIZATION_NONE).extractGpuShaderInfo(shader)
    texture = next(t for t in shader.getTextures() if "gamut_cusp_table" in t.textureName)
    values = np.asarray(texture.getValues()).reshape(-1, 3)
    if values.shape != (363, 3) or not np.array_equal(values[:3], values[-3:]):
        raise ValueError(f"Unexpected OCIO cusp table for {view}")
    # Colour configures NumPy's legacy string precision at import time.
    rows = [[float(np.format_float_positional(v, unique=True)) for v in row]
            for row in values[1:-2]]
    if not np.array_equal(np.asarray(rows, dtype=np.float32), values[1:-2]):
        raise ValueError(f"Loss of precision in {view}")
    return rows


def monitor_codes(ap0, view, display):
    group = ocio.GroupTransform()
    group.appendTransform(ocio.BuiltinTransform(OUTPUT.format(view)))
    group.appendTransform(ocio.BuiltinTransform(DISPLAY.format(display)))
    # Compose adjacent RGB→XYZ→RGB matrices before float32 evaluation. A
    # redundant round trip otherwise turns true black channels into visible
    # code errors near the steep part of PQ and gamma 2.6.
    processor = CONFIG.getProcessor(group).getOptimizedCPUProcessor(ocio.OPTIMIZATION_COMP_MATRIX)
    codes = np.array(ap0, dtype=np.float32)
    processor.applyRGB(codes)
    return np.clip(codes.astype(np.float64), 0, 1)


def hlg_codes(ap0, view):
    # OCIO 2.6's REC2100_SURROUND imposes a 1e-4 floor on the gain input.
    # The Academy CTL and BT.2100 apply the inverse OOTF down to zero.
    # Preserve both references so the difference in deep shadows is visible.
    processor = CONFIG.getProcessor(ocio.BuiltinTransform(OUTPUT.format(view)))
    xyz = np.array(ap0, dtype=np.float32)
    processor.getOptimizedCPUProcessor(ocio.OPTIMIZATION_NONE).applyRGB(xyz)
    rgb = colour.XYZ_to_RGB(100 * xyz.astype(np.float64), "ITU-R BT.2020")
    # NumPy evaluates the unused logarithmic branch of the OETF below the toe.
    with np.errstate(invalid="ignore", divide="ignore"):
        signal = colour.models.eotf_inverse_BT2100_HLG(np.maximum(rgb, 0))
    return np.clip(signal, 0, 1)


def rec709_chart():
    # The teaching chart starts in linear Rec.709, separately from the AP0
    # stress grid. OCIO supplies both the input CAT and display transform.
    view, display = PRESETS["rec709"]
    group = ocio.GroupTransform()
    group.appendTransform(ocio.BuiltinTransform(
        "UTILITY - ACES-AP1_to_LINEAR-REC709_BFD", ocio.TRANSFORM_DIR_INVERSE
    ))
    for name in ["ACEScg_to_ACES2065-1", OUTPUT.format(view), DISPLAY.format(display)]:
        group.appendTransform(ocio.BuiltinTransform(name))
    processor = CONFIG.getProcessor(group).getOptimizedCPUProcessor(ocio.OPTIMIZATION_COMP_MATRIX)
    level = 0.18 * 2 ** np.linspace(-6.5, 6.5, 9)
    stops = [-5, -4, -3.5, -3, 0, 3]
    samples = [[r, g, b] for b in level for g in level for r in level]
    samples.extend([[0.18 * 2**stop] * 3 for stop in stops])
    codes = np.array(samples, dtype=np.float32)
    processor.applyRGB(codes)
    values = codes.astype(np.float64).round(9).tolist()
    return {"signal": values[:729], "stops": stops, "neutral": values[729:]}


def measured_xyz(codes, display):
    # Decode what would actually be sent on a nominal full-range link.
    # SMPTE ST 428-1 sets XYZ full scale to 52.37 cd/m², not 48.
    if display == "DCDM-D65":
        return colour.models.eotf_DCDM(codes)
    if display == "REC.1886-REC.709":
        rgb = colour.models.eotf_BT1886(codes, L_W=100)
        return colour.RGB_to_XYZ(rgb, "ITU-R BT.709")
    if display == "G2.6-P3-D65":
        return 100 * colour.RGB_to_XYZ(codes, "P3-D65", apply_cctf_decoding=True)
    if display == "G2.6-P3-DCI-BFD":
        return 48 * colour.RGB_to_XYZ(codes, "DCI-P3", apply_cctf_decoding=True)
    if display == "REC.2100-PQ":
        return colour.RGB_to_XYZ(colour.models.eotf_ST2084(codes), "ITU-R BT.2020")
    if display == "REC.2100-HLG-1000nit":
        return colour.RGB_to_XYZ(colour.models.eotf_BT2100_HLG(codes), "ITU-R BT.2020")
    raise ValueError(display)


def generate():
    if ocio.__version__ != "2.6.0" or colour.__version__ != "0.4.4":
        raise RuntimeError("Use scripts/reference-requirements.txt for monitor fixtures")
    views = sorted({view for view, _ in PRESETS.values()} - {"SDR-100nit-REC709"})
    write("src/data/aces2-monitors.json", {
        "engine": f"OpenColorIO {ocio.__version__}",
        "transform": OUTPUT,
        "gamutCusps": {view: cusps(view) for view in views},
    })

    # Film exposures vary independently in AP0. Include inputs that reach
    # the highlight shoulder, AP1 clipping and the HLG signal boundary.
    checks = [
        [v] * 3 for v in (0, 0.001, 0.018, 0.18, 1, 4, 32, 128, 512, 4096, 65504)
    ] + [
        [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1],
        [0.18, 0.12, 0.04], [0.01, 0.5, 5], [3.25, 0.47, 0.025],
        [-0.2, 0.3, 1.7], [0.04, 1.33, -2.06], [-0.2, -0.2, -0.2],
        [4, 0.1, 25], [300, 100, 0.01], [0.5, 0.03, 320],
        [1.49, 0.0085, 1.59], [1.96, 0.445, 10.56],
        [0.19202511, 0.024120342, 0.00003026146],
    ]
    levels = (0.18 * 2 ** np.linspace(-6.5, 9.5, 9)).tolist()
    lattice = [[r, g, b] for b in levels for g in levels for r in levels]
    samples = checks + lattice
    outputs = {}
    for key, (view, display) in PRESETS.items():
        if key == "hlg-1000":
            codes = hlg_codes(samples, view)
        else:
            codes = monitor_codes(samples, view, display)
        xyz = measured_xyz(codes[:len(checks)], display)
        outputs[key] = {
            "view": OUTPUT.format(view),
            "display": DISPLAY.format(display),
            "signal": codes.round(9).tolist(),
            "xyzNits": xyz.round(9).tolist(),
            "rec2020Nits": colour.XYZ_to_RGB(xyz, "ITU-R BT.2020").round(9).tolist(),
        }
    # A fixed AP1 green near cancellation of the red term in Bradford
    # P3-D65 → P3-DCI. Tiny float32 differences are magnified by gamma 2.6.
    boundary = [-56.6219596862793, 0.00019859928579535335, 0.028331050649285316]
    boundary_code = monitor_codes([boundary], *PRESETS["p3-dci"])
    xyz_d65 = colour.RGB_to_XYZ(
        checks, "ACES2065-1", illuminant=[0.3127, 0.329], chromatic_adaptation_transform="Bradford"
    )
    write("tests/reference/monitor.json", {
        "ocio": ocio.__version__,
        "colour": colour.__version__,
        "ap0": checks,
        "xyzD65": xyz_d65.tolist(),
        "dciBoundary": {"ap0": boundary, "signal": boundary_code[0].tolist()},
        "rec709Chart": rec709_chart(),
        "levels": levels,
        "ocioHlg": monitor_codes(samples, *PRESETS["hlg-1000"]).round(9).tolist(),
        "outputs": outputs,
    })


if __name__ == "__main__":
    generate()
