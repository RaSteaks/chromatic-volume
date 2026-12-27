"""Bake measured colour-science datasets and independent reference values.

Run with the pinned reference environment (see docs/COLOR-SCIENCE.md):

    REFERENCE_PYTHON=/path/to/python npm run generate:figure-data

Outputs
-------
src/data/spectral.json   Full 1 nm CIE 1931 and 1964 observers, 5 nm RGB CMFs
                         and illuminant data, camera tables on their published grids: NPL
                         Nikon / Sigma from Colour Science, ARRI D21 and
                         Sony α7S III from scripts/data/rawtoaces-data/.
src/data/gamuts.json     Original 1 nm CIE 1931 chromaticity locus, Pointer's
                         gamut (LCh under SC and Bradford-adapted XYZ D65),
                         and MacAdam (1942) ellipses.
src/data/tm30.json       ANSI/IES TM-30-18 hue-bin averages computed from the
                         99 CES spectra for a fixed set of light sources.
tests/reference/figures.json
                         Values produced by Colour Science for the website's
                         independent TypeScript implementations.

The generator never imports website code.
"""

from __future__ import annotations

import hashlib
import json
import sys
import warnings
from pathlib import Path

import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial import ConvexHull, HalfspaceIntersection

warnings.filterwarnings("ignore")
import colour  # noqa: E402
from colour.adaptation import chromatic_adaptation_VonKries  # noqa: E402
from colour.models import (  # noqa: E402
    CCS_ILLUMINANT_POINTER_GAMUT,
    DATA_MACADAM_1942_ELLIPSES,
    DATA_POINTER_GAMUT_VOLUME,
)

ROOT = Path(__file__).resolve().parent.parent
SHAPE = colour.SpectralShape(380, 780, 5)
WAVELENGTHS = np.arange(380, 785, 5)


def rounded(values, digits=8):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def resample(sd):
    return sd.copy().align(SHAPE, extrapolator_kwargs={"method": "Constant", "left": 0, "right": 0})


def write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1024:.1f} KiB)")


cmfs = colour.MSDS_CMFS["CIE 1931 2 Degree Standard Observer"].copy().align(SHAPE)
cmf_values = cmfs.values
# Use the original 1 nm observer for the chromaticity outline: a chord joining
# adjacent 5 nm samples can put monochromatic primaries outside the polygon.
locus_observer = colour.MSDS_CMFS["CIE 1931 2 Degree Standard Observer"]
assert locus_observer.shape.interval == 1
cmfs_10 = colour.MSDS_CMFS["CIE 1964 10 Degree Standard Observer"]
assert cmfs_10.shape == locus_observer.shape
# Colour 0.4.4 rounds eight small y-bar values above 818 nm. Use the CIE
# table for the app, keeping Colour's own observer as the independent check.
# Its published SHA-256 uses CRLF while Git normalizes text files to LF.
cie_file = ROOT / "scripts/data/cie/CIE_xyz_1931_2deg.csv"
cie_bytes = cie_file.read_text(encoding="ascii").replace("\n", "\r\n").encode("ascii")
if hashlib.sha256(cie_bytes).hexdigest() != "fa663e3535a7e0763a745993a1f0a192eb0275ac46ad2d1befd7626841e713c1":
    raise ValueError("CIE 1931 observer differs from DOI 10.25039/CIE.DS.xvudnb9b")
cie_rows = np.loadtxt(cie_file, delimiter=",")
np.testing.assert_array_equal(cie_rows[:, 0], locus_observer.wavelengths)
observer_table = cie_rows[:, 1:]
locus_xy = colour.XYZ_to_xy(observer_table)
locus_credit = "CIE 2019, 10.25039/CIE.DS.xvudnb9b (CC BY-SA 4.0)"
integration_rows = observer_table[WAVELENGTHS - int(locus_observer.shape.start)]
wright_guild = colour.MSDS_CMFS["Wright & Guild 1931 2 Degree RGB CMFs"].copy().align(SHAPE)
d65 = resample(colour.SDS_ILLUMINANTS["D65"])
illuminant_a = resample(colour.SDS_ILLUMINANTS["A"])

cameras = {}
# Cinema-relevant cameras from AMPAS rawtoaces-data (Apache-2.0), vendored at
# commit e9b8503 in scripts/data/rawtoaces-data/. Both files are already
# tabulated on the 380–780 nm / 5 nm grid; check that instead of resampling.
RAWTOACES = ROOT / "scripts/data/rawtoaces-data"
for name, stem in (
    ("ARRI D21 (rawtoaces)", "ARRI_D21_380_780_5"),
    ("Sony α7S III (rawtoaces)", "Sony_ILCE-7SM3_380_780_5"),
):
    spectral_data = json.loads((RAWTOACES / f"{stem}.json").read_text())["spectral_data"]
    assert spectral_data["index"]["main"] == ["R", "G", "B"], stem
    table = spectral_data["data"]["main"]
    assert sorted(map(int, table)) == WAVELENGTHS.tolist(), stem
    values = np.array([table[str(w)] for w in WAVELENGTHS], dtype=float)
    cameras[name] = {
        "start": 380.0,
        "step": 5,
        "r": rounded(values[:, 0], 6),
        "g": rounded(values[:, 1], 6),
        "b": rounded(values[:, 2], 6),
    }
for name in colour.MSDS_CAMERA_SENSITIVITIES:
    msds = colour.MSDS_CAMERA_SENSITIVITIES[name]
    # Keep the published grid. Sprague resampling creates a negative red
    # sensitivity between Sigma's first two bins and changes the fit weights.
    cameras[name] = {
        "start": int(msds.shape.start),
        "step": int(msds.shape.interval),
        "r": rounded(msds.values[:, 0], 6),
        "g": rounded(msds.values[:, 1], 6),
        "b": rounded(msds.values[:, 2], 6),
    }

write(
    ROOT / "src/data/spectral.json",
    {
        "source": f"observer1931 and cmf: {locus_credit}. Other tables: Colour Science 0.4.4 datasets; ARRI / Sony camera sensitivities from AMPAS rawtoaces-data e9b8503 (Apache-2.0)",
        "start": 380,
        "step": 5,
        "observer1931": {
            "start": int(locus_observer.shape.start),
            "step": int(locus_observer.shape.interval),
            "xyz": observer_table.tolist(),
        },
        "cmf": {
            "x": integration_rows[:, 0].tolist(),
            "y": integration_rows[:, 1].tolist(),
            "z": integration_rows[:, 2].tolist(),
        },
        "observer1964": {
            "start": int(cmfs_10.shape.start),
            "step": int(cmfs_10.shape.interval),
            "xyz": rounded(cmfs_10.values, 12),
        },
        "rgbCmf": {
            "name": "Wright & Guild 1931 2° RGB CMFs",
            "r": rounded(wright_guild.values[:, 0], 6),
            "g": rounded(wright_guild.values[:, 1], 6),
            "b": rounded(wright_guild.values[:, 2], 6),
        },
        "d65": rounded(d65.values, 5),
        "a": rounded(illuminant_a.values, 5),
        "cameras": cameras,
    },
)

# Pointer's gamut: L 15–90 × 36 hues, CIELAB under illuminant SC.
xy_sc = CCS_ILLUMINANT_POINTER_GAMUT
xy_d65 = colour.CCS_ILLUMINANTS["CIE 1931 2 Degree Standard Observer"]["D65"]
lab = colour.LCHab_to_Lab(DATA_POINTER_GAMUT_VOLUME)
xyz_sc = colour.Lab_to_XYZ(lab, xy_sc)
xyz_d65 = chromatic_adaptation_VonKries(
    xyz_sc, colour.xy_to_XYZ(xy_sc), colour.xy_to_XYZ(xy_d65), transform="Bradford"
)
ellipses = DATA_MACADAM_1942_ELLIPSES
locus_hull = ConvexHull(locus_xy)
write(
    ROOT / "src/data/gamuts.json",
    {
        "spectralLocus": {
            "source": locus_credit,
            "start": int(locus_observer.shape.start),
            "step": 1,
            "xy": locus_xy.tolist(),
            # Any nonnegative mixture of wavelengths lies in the convex hull,
            # including the purple boundary and the small concavities of the tabulated locus.
            "hullVertices": locus_hull.vertices.tolist(),
            "hullEquations": rounded(locus_hull.equations, 12),
        },
        "pointer": {
            "source": "Pointer (1980), via Colour Science 0.4.4",
            "illuminant": rounded(xy_sc, 6),
            "lch": DATA_POINTER_GAMUT_VOLUME.astype(float).tolist(),
            "xyzD65": rounded(xyz_d65, 7),
        },
        "macadam": {
            "source": "MacAdam (1942), Wyszecki & Stiles Table 2(5.4.1), calculated columns",
            # x, y, semi-major a, semi-minor b (real xy units), θ in degrees.
            "ellipses": [
                [float(x), float(y), float(a) / 1000, float(b) / 1000, float(t)]
                for x, y, _a, _b, _t, a, b, t in ellipses
            ],
        },
    },
)

TM30_SOURCES = {
    "A": "CIE A 白炽灯",
    "FL2": "FL2 冷白荧光灯",
    "FL11": "FL11 三基色荧光灯",
    "HP1": "HP1 高压钠灯",
    "LED-B3": "LED-B3 荧光粉白光 LED",
    "LED-RGB1": "LED-RGB1 三色 LED",
    "LED-V1": "LED-V1 紫光激发 LED",
}
def equal_y_spectrum(distribution):
    # Both plotted SPDs give the photopic Y of the flat spectrum at value 1.
    values = resample(distribution).values
    return rounded(values * cmf_values[:, 1].sum() / (values @ cmf_values[:, 1]), 7)


tm30 = []
for key, label in TM30_SOURCES.items():
    sd = colour.SDS_ILLUMINANTS[key].copy()
    spec = colour.quality.colour_fidelity_index_ANSIIESTM3018(sd, additional_data=True)
    # CVG eqs. 58–59 use the mean of individual reference CES hue angles.
    # The local shift metrics use the nominal bin centre instead.
    reference_hues = spec.colorimetry_data[1].JMh[:, 2]
    bins = [reference_hues[spec.bins == j] for j in range(16)]
    tm30.append(
        {
            "id": key,
            "name": label,
            "spd": equal_y_spectrum(sd),
            "referenceSpd": equal_y_spectrum(spec.sd_reference),
            "cct": round(float(spec.CCT), 1),
            "duv": round(float(spec.D_uv), 5),
            "rf": round(float(spec.R_f), 2),
            "rg": round(float(spec.R_g), 2),
            "test": rounded(spec.averages_test, 5),
            "reference": rounded(spec.averages_reference, 5),
            "referenceHue": rounded([h.mean() for h in bins], 7),
            "counts": [int(h.size) for h in bins],
            "rcs": rounded(spec.R_cs, 3),
            "rhs": rounded(spec.R_hs, 4),
        }
    )
write(
    ROOT / "src/data/tm30.json",
    {"source": "ANSI/IES TM-30-18 via Colour Science 0.4.4 (99 CES)", "sources": tm30},
)

# ---------------------------------------------------------------- references
rng = np.random.default_rng(20261109)
srgb = np.vstack(
    [
        np.eye(3),
        [[1, 1, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1], [0.5, 0.5, 0.5], [0.2, 0.4, 0.8]],
        rng.random((24, 3)),
    ]
)
xyz = colour.RGB_to_XYZ(
    srgb, colour.RGB_COLOURSPACES["sRGB"], apply_cctf_decoding=True
)

white_luminance = 203.0
d65_xyz = colour.xy_to_XYZ(xy_d65)
zcam = colour.XYZ_to_ZCAM(
    xyz * white_luminance,
    d65_xyz * white_luminance,
    L_A=0.2 * white_luminance,
    Y_b=0.2 * white_luminance,
    surround=colour.VIEWING_CONDITIONS_ZCAM["Average"],
    compute_H=False,
)
# Vary the white, background and surround separately for the workbench's
# D65-relative correlates. Keep the stimulus fixed across changes.
viewing_cases = []
for peak, adapting, background, name in [
    (203, 40.6, 40.6, "Average"),
    (100, 40.6, 40.6, "Average"),
    (100, 40.6, 20, "Average"),
    (100, 40.6, 20, "Dim"),
    (100, 5, 20, "Dim"),
    (1000, 200, 200, "Dark"),
]:
    surround = colour.VIEWING_CONDITIONS_ZCAM[name]
    sample = colour.XYZ_to_ZCAM(
        np.array([0.3, 0.2, 0.1]) * peak, d65_xyz * peak,
        L_A=adapting, Y_b=background, surround=surround, compute_H=False,
    )
    viewing_cases.append({
        "whiteLuminance": peak, "adaptingLuminance": adapting,
        "backgroundLuminance": background,
        "surround": {"F_s": surround.F_s, "F": surround.F},
        "expected": [float(sample.J), float(sample.C), float(sample.h)],
    })
with colour.domain_range_scale("ignore"):
    jzazbz = colour.XYZ_to_Jzazbz(xyz * white_luminance)

signal = np.linspace(0, 1, 21)
linear = np.array([0, 1e-4, 1e-3, 0.005, 0.0026, 0.01, 0.0625, 0.18, 0.5, 1, 2, 8, 50])
temperatures = [999.9, 1000, 2000, 2856, 4000, 5000, 6500, 10000, 75000, 99000, 100000, 100001]
bb_xy = [
    colour.XYZ_to_xy(
        colour.sd_to_XYZ(colour.sd_blackbody(t, locus_observer.shape), locus_observer, method="Integration")
    ).tolist()
    for t in temperatures
]
daylight_xy = [colour.temperature.CCT_to_xy_CIE_D(t).tolist() for t in [4000, 5000, 6500, 10000]]

# Use Colour's Luv conversion for the blackbody probe distances.
def ucs_1976(xy):
    return colour.Luv_to_uv(colour.XYZ_to_Luv(colour.xy_to_XYZ(xy)))


def compare_triangles(selected, reference, white):
    a = ConvexHull(selected)
    b = ConvexHull(reference)
    # D65 lies strictly inside each pair, also for RGB spaces adopted at D50/D60.
    common = HalfspaceIntersection(np.vstack([a.equations, b.equations]), white)
    return [a.volume / b.volume, ConvexHull(common.intersections).volume / b.volume]


primaries = {
    key: colour.RGB_COLOURSPACES[name].primaries
    for key, name in {
        "srgb-linear": "ITU-R BT.709", "p3-linear": "P3-D65", "a98rgb-linear": "Adobe RGB (1998)",
        "rec2020-linear": "ITU-R BT.2020",
        "acescg": "ACEScg", "aces2065-1": "ACES2065-1", "dwg-linear": "DaVinci Wide Gamut",
    }.items()
}
# The website uses the published camera matrices. In particular the rounded
# RED and DJI coefficients imply slightly different xy than the catalogue.
for key, name in {
    "camera-sgamut3": "S-Gamut3", "camera-sgamut3cine": "S-Gamut3.Cine",
    "camera-arri4": "ARRI Wide Gamut 4", "camera-arri3": "ARRI Wide Gamut 3",
    "camera-redwide": "REDWideGamutRGB", "camera-canon": "Cinema Gamut",
    "camera-vgamut": "V-Gamut", "camera-blackmagic": "Blackmagic Wide Gamut",
    "camera-dgamut": "DJI D-Gamut",
}.items():
    primaries[key] = colour.XYZ_to_xy(colour.RGB_COLOURSPACES[name].matrix_RGB_to_XYZ.T)
# Colour 0.4.4 rounds these primaries to four decimal places. Use the
# published six-digit definition, https://www.w3.org/TR/css-color-4/#predefined-prophoto-rgb
primaries["prophoto-linear"] = np.array([
    [0.734699, 0.265301], [0.159597, 0.840403], [0.036598, 0.000105],
])
# The Luv→XYZ detour in Colour 0.4.4 loses the AP0 green at X=0. Colour's
# direct xy→u′v′ transform preserves that vertex at (0, 0.6) for Qhull.
uv_primaries = {key: colour.xy_to_Luv_uv(xy) for key, xy in primaries.items()}
uv_d65 = colour.xy_to_Luv_uv(xy_d65)
comparisons = [
    {
        "selected": first, "reference": second,
        "xy": rounded(compare_triangles(a, b, xy_d65), 12),
        "uv": rounded(compare_triangles(uv_primaries[first], uv_primaries[second], uv_d65), 12),
    }
    for first, a in primaries.items() for second, b in primaries.items()
]

# Solve on the same published grids (six decimal sensor tables) using
# NumPy's least squares solver, independently of the web normal equations.
grids = {
    name: camera["start"] + np.arange(len(camera["r"])) * camera["step"]
    for name, camera in cameras.items()
}
common_nm = sorted(set.intersection(*(set(w) for w in grids.values())))
camera_fits = []
for name, camera in cameras.items():
    sensors = np.column_stack([camera[c] for c in "rgb"])
    for common in (False, True):
        wavelengths = np.array(common_nm) if common else grids[name]
        sensor = sensors[np.searchsorted(grids[name], wavelengths)]
        expected = locus_observer[wavelengths]
        coeff, _, rank, _ = np.linalg.lstsq(sensor, expected, rcond=None)
        assert rank == 3
        fitted = sensor @ coeff
        camera_fits.append({
            "name": name, "common": common, "matrix": rounded(coeff.T, 11),
            "at550": rounded(fitted[np.searchsorted(wavelengths, 550)], 11),
            "rms": float(np.linalg.norm(fitted - expected) / np.linalg.norm(expected)),
        })

bb_probes = []
for t in [2000, 3000, 3200, 5600, 6504, 10000]:
    sd = colour.sd_blackbody(t, locus_observer.shape)
    xy = colour.XYZ_to_xy(colour.sd_to_XYZ(sd, locus_observer, method="Integration"))
    # Maximise radiance over wavelength rather than reusing Wien's constant.
    peak = minimize_scalar(
        lambda nm: -colour.colorimetry.planck_law(nm * 1e-9, t, c2=1.4388e-2),
        bounds=(250, 1600), method="bounded"
    )
    assert peak.success
    bb_probes.append({
        "kelvin": t, "s610": sd[610] / sd[560], "peakNm": float(peak.x),
        "distanceD65": float(np.linalg.norm(ucs_1976(xy) - ucs_1976(xy_d65))),
    })

pulses = [(450, 550), (500, 600), (380, 450), (600, 780), (550, 650)]
illuminant_e = colour.sd_ones(SHAPE)
optimal = []
for start, end in pulses:
    values = ((WAVELENGTHS >= start) & (WAVELENGTHS <= end)).astype(float)
    sd = colour.SpectralDistribution(dict(zip(WAVELENGTHS, values)))
    optimal.append(
        {
            "start": start,
            "end": end,
            "xyz": (colour.sd_to_XYZ(sd, cmfs, illuminant_e, method="Integration") / 100).tolist(),
        }
    )

dwg = colour.RGB_COLOURSPACES["DaVinci Wide Gamut"]

# CCT and Duv (Ohno 2013) for the chromaticity probe.
cct_xy = [
    [0.3127, 0.3290],
    [0.44757, 0.40745],
    [0.3457, 0.3585],
    [0.2800, 0.2900],
    [0.5000, 0.4150],
    [0.3300, 0.3600],
    [0.3800, 0.3600],
]
cct_ohno = [
    colour.temperature.uv_to_CCT_Ohno2013(colour.xy_to_UCS_uv(np.array(xy))).tolist()
    for xy in cct_xy
]

# Independent off-locus pairs, including both ends of the supported CCT range.
# Estimate the normal with a centred five-point stencil over Colour's spectra.
# The browser instead differentiates the spectral integral analytically.
isotherms = []
for kelvin in [1000, 2000, 4000, 5600, 6504, 10000, 50000, 99999, 100000]:
    temperatures_nearby = kelvin * (1 + np.arange(-2, 3) * 0.0005)
    spectra = colour.colorimetry.planck_law(
        locus_observer.wavelengths * 1e-9, temperatures_nearby
    )
    uv = colour.xy_to_UCS_uv(colour.XYZ_to_xy(spectra.T @ locus_observer.values))
    tangent = uv[0] - 8 * uv[1] + 8 * uv[3] - uv[4]
    normal = np.array([tangent[1], -tangent[0]]) / np.linalg.norm(tangent)
    for duv in [0.02, -0.02]:
        point = uv[2] + duv * normal
        isotherms.append({"kelvin": kelvin, "duv": duv, "uv": point.tolist()})

# Samples of each linear 9³ cube that fall outside the optimal colour solid
# (illuminant E, adapted from D65 with Bradford). Quoted in the volume figures.
from itertools import product as _product  # noqa: E402

surface = colour.volume.XYZ_outer_surface(cmfs, illuminant_e)
# The finite observer grid gives the perfect diffuser a slightly different
# chromaticity from theoretical E. Adapt to the white used by this solid.
sampled_white = cmf_values.sum(axis=0) / cmf_values[:, 1].sum()
facets = ConvexHull(surface).equations
grid = np.linspace(0, 1, 9)
cube = np.array(list(_product(grid, grid, grid)))
outside_optimal = {}
for key, name, decode in (
    ("srgb", "sRGB", True),
    ("acescg", "ACEScg", False),
    ("dwg-linear", "DaVinci Wide Gamut", False),
    ("camera-arri4", "ARRI Wide Gamut 4", False),
    ("camera-sgamut3", "S-Gamut3", False),
):
    space = colour.RGB_COLOURSPACES[name].copy()
    if key == "srgb":
        # Match Color.js' primary-derived matrix, including its exact white.
        space.use_derived_transformation_matrices(True)
    cube_linear = colour.models.eotf_sRGB(cube) if decode else cube
    tristimulus = np.einsum("ij,nj->ni", space.matrix_RGB_to_XYZ, cube_linear)
    tristimulus = chromatic_adaptation_VonKries(
        tristimulus, colour.xy_to_XYZ(space.whitepoint), d65_xyz, "Bradford"
    )
    in_e = chromatic_adaptation_VonKries(tristimulus, d65_xyz, sampled_white, "Bradford")
    # Unit facet normals give signed distances in relative XYZ. A tolerance
    # on skinny Delaunay simplices instead depends on the triangulation.
    distances = (in_e @ facets[:, :3].T + facets[:, 3]).max(axis=1)
    assert np.all(np.abs(distances[[0, -1]]) < 1e-9), name
    outside_optimal[key] = int((distances > 1e-9).sum())
write(
    ROOT / "tests/reference/figures.json",
    {
        "srgb": srgb.tolist(),
        "xyz": xyz.tolist(),
        "zcam": {
            "whiteLuminance": white_luminance,
            "viewings": viewing_cases,
            "J": np.asarray(zcam.J).tolist(),
            "C": np.asarray(zcam.C).tolist(),
            "h": np.asarray(zcam.h).tolist(),
        },
        "jzazbz": jzazbz.tolist(),
        "ipt": colour.XYZ_to_IPT(xyz).tolist(),
        "lms": np.einsum("ij,nj->ni", colour.models.ipt.MATRIX_IPT_XYZ_TO_LMS, xyz).tolist(),
        "dwg": {
            "toXYZ": dwg.matrix_RGB_to_XYZ.tolist(),
            "signal": signal.tolist(),
            "linear": linear.tolist(),
            "diEncode": colour.models.oetf_DaVinciIntermediate(linear).tolist(),
            "diDecode": colour.models.oetf_inverse_DaVinciIntermediate(signal).tolist(),
        },
        "pq": {
            "nits": [0, 0.1, 1, 10, 100, 203, 1000, 4000, 10000],
            "signal": colour.models.eotf_inverse_ST2084(
                np.array([0, 0.1, 1, 10, 100, 203, 1000, 4000, 10000])
            ).tolist(),
        },
        "hlg": {
            "linear": [0, 0.01, 1 / 12, 0.1, 0.26, 0.5, 1],
            "signal": colour.models.oetf_BT2100_HLG(
                np.array([0, 0.01, 1 / 12, 0.1, 0.26, 0.5, 1])
            ).tolist(),
        },
        "logc4": colour.models.log_encoding_ARRILogC4(linear).tolist(),
        "slog3": colour.models.log_encoding_SLog3(linear).tolist(),
        "blackbody": {"temperatures": temperatures, "xy": bb_xy, "probes": bb_probes},
        "gamutComparisons": comparisons,
        "cameraFits": camera_fits,
        "daylight": {"temperatures": [4000, 5000, 6500, 10000], "xy": daylight_xy},
        "optimal": optimal,
        "outsideOptimal": outside_optimal,
        "cct": {
            "xy": cct_xy,
            "cct": [value[0] for value in cct_ohno],
            "duv": [value[1] for value in cct_ohno],
            "isotherms": isotherms,
        },
        "d65xy": colour.XYZ_to_xy(colour.sd_to_XYZ(d65, cmfs, method="Integration")).tolist(),
    },
)
print("python", sys.version.split()[0], "colour", colour.__version__)
