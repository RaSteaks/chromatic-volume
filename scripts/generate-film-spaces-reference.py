"""Independent anchors for the named spaces and the LUT colour pipeline.

Run with the pinned REFERENCE_PYTHON using npm run generate:figure-data.
All matrices, transfer functions and appearance models come from Colour.
The two BT.2100 display encodings are also evaluated by OpenColorIO.
"""

import json
from pathlib import Path

import colour
import numpy as np
import PyOpenColorIO as ocio

ROOT = Path(__file__).resolve().parents[1]
D65 = [0.3127, 0.329]
WHITE_NITS = 203
m = colour.models
spaces = {
    "dwg-intermediate": ("DaVinci Wide Gamut", m.oetf_DaVinciIntermediate),
    "acescct": ("ACEScg", m.log_encoding_ACEScct),
    "aces2065-1": ("ACES2065-1", np.asarray),
    "arri-logc4": ("ARRI Wide Gamut 4", m.log_encoding_ARRILogC4),
    "sony-slog3-cine": ("S-Gamut3.Cine", m.log_encoding_SLog3),
    "red-log3g10": ("REDWideGamutRGB", m.log_encoding_Log3G10),
    "canon-clog2": ("Cinema Gamut", m.log_encoding_CanonLog2),
}

# Primaries exercise each matrix column. Include signed values, super-white
# and the DaVinci Intermediate, ACEScct and S-Log3 transfer break points.
scene_light = np.array([
    [0, 0, 0], [1, 1, 1], [.18, .18, .18],
    [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, .125, 1],
    [-.04, .18, 2.5], [.0032, .023, .8],
    [.00262409, .0078125, .01125], [.006, .5, 16],
])
scene = {}
for name, (gamut, encode) in spaces.items():
    space = colour.RGB_COLOURSPACES[gamut].copy()
    if gamut in {"ACES2065-1", "ACEScg", "DaVinci Wide Gamut"}:
        space.use_derived_transformation_matrices(True)
    xyz = colour.RGB_to_XYZ(
        scene_light, space, illuminant=D65, chromatic_adaptation_transform="Bradford"
    )
    # Colour evaluates both branches of np.where even in the linear toe.
    with np.errstate(invalid="ignore", divide="ignore"):
        signals = encode(scene_light)
    scene[name] = [
        {"rgb": rgb.tolist(), "xyz": value.tolist()}
        for rgb, value in zip(signals, xyz)
    ]

config = ocio.Config.CreateRaw()
displays = {
    "pq": "DISPLAY - CIE-XYZ-D65_to_REC.2100-PQ",
    "hlg": "DISPLAY - CIE-XYZ-D65_to_REC.2100-HLG-1000nit",
}
processors = {
    key: config.getProcessor(ocio.BuiltinTransform(style)).getOptimizedCPUProcessor(
        ocio.OPTIMIZATION_NONE
    )
    for key, style in displays.items()
}
display = []
for nits in [
    [0, 0, 0], [100, 100, 100], [203, 203, 203], [1000, 1000, 1000],
    [120, 580, 22], [1, 20, 990], [2, 10, 8], [750, 6, 982],
    [4000, 4000, 4000], [10000, 10000, 10000],
]:
    xyz_nits = colour.RGB_to_XYZ(nits, colour.RGB_COLOURSPACES["ITU-R BT.2020"])
    # OCIO display built-ins expect XYZ normalised to 100 cd/m², whereas the
    # relative XYZ convention of this fixture is Y=1 at BT.2408 diffuse white.
    ocio_xyz = (xyz_nits / 100).tolist()
    sample = {
        "nits": nits,
        "xyz": (xyz_nits / WHITE_NITS).tolist(),
        "pq": m.eotf_inverse_ST2084(nits).tolist(),
        "ocioPq": processors["pq"].applyRGB(ocio_xyz),
        "ictcp": m.RGB_to_ICtCp(nits, method="ITU-R BT.2100-2 PQ").tolist(),
    }
    if max(nits) <= 1000:
        with np.errstate(invalid="ignore", divide="ignore"):
            sample["hlg"] = m.eotf_inverse_BT2100_HLG(nits).tolist()
        sample["ocioHlg"] = processors["hlg"].applyRGB(ocio_xyz)
    display.append(sample)

# BT.2100-3 Table 5 note 5f reference gamma values. Colour 0.4.4 defaults
# to the earlier monitoring formula even outside the 400–2000 cd/m² range.
hlg = []
for peak, gamma in [
    (400, 1.0328651963577442), (1000, 1.2), (2000, 1.326432598178872),
    (4000, 1.4811852), (10000, 1.702315536266557),
]:
    for signal in [[.75, .75, .75], [.25, .5, 1], [.004, .002, .001]]:
        hlg.append({
            "peak": peak,
            "signal": signal,
            "nits": m.eotf_BT2100_HLG(signal, L_W=peak, gamma=gamma).tolist(),
        })

cam16 = []
for xyz in [
    [0, 0, 0], colour.xy_to_XYZ(D65).tolist(), [.035, .036, .028],
    [.2, .5, .68], [.58, .28, .05], [.3, .13, 1.6],
]:
    ucs = colour.XYZ_to_CAM16UCS(
        xyz, XYZ_w=colour.xy_to_XYZ(D65), L_A=64 / np.pi * .2, Y_b=20,
        surround=colour.VIEWING_CONDITIONS_CAM16["Average"], discount_illuminant=False,
    )
    cam16.append({"xyz": xyz, "ucs": ucs.tolist()})

data = {
    "colour": colour.__version__,
    "ocio": ocio.__version__,
    "displays": displays,
    "sceneLight": scene_light.tolist(),
    "scene": scene,
    "display": display,
    "hlg": hlg,
    "cam16": cam16,
}
path = ROOT / "tests" / "reference" / "film-spaces.json"
path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")
print("Colour", colour.__version__, "OpenColorIO", ocio.__version__, path)
