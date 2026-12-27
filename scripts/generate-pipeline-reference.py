"""Independent manual camera-code → grade → monitor → ΔEITP checkpoints.

Run with the environment in scripts/reference-requirements.txt. Reuse the
monitor generator's OCIO processors and Colour display decoders without
reading browser code, serialized tables or the monitor test fixture.
"""

from __future__ import annotations

import json
import runpy
from pathlib import Path

import numpy as np

monitor = runpy.run_path(str(Path(__file__).with_name("generate-monitor-reference.py")))
colour = monitor["colour"]
m = colour.models
D65 = [0.3127, 0.329]
CAMERAS = {
    "camera-arri4-logc4": ("ARRI Wide Gamut 4", m.log_decoding_ARRILogC4),
    "camera-arri3-logc3": ("ARRI Wide Gamut 3", m.log_decoding_ARRILogC3),
    "camera-sgamut3cine-slog3": ("S-Gamut3.Cine", m.log_decoding_SLog3),
    "camera-sgamut3-slog3": ("S-Gamut3", m.log_decoding_SLog3),
    "camera-canon-clog2": ("Cinema Gamut", m.log_decoding_CanonLog2),
    "camera-canon-clog3": ("Cinema Gamut", m.log_decoding_CanonLog3),
    "camera-vgamut-vlog": ("V-Gamut", m.log_decoding_VLog),
    "camera-redwide-log3g10": ("REDWideGamutRGB", m.log_decoding_Log3G10),
    "camera-blackmagic-bmfilm5": ("Blackmagic Wide Gamut", m.oetf_inverse_BlackmagicFilmGeneration5),
    "camera-ngamut-nlog": ("N-Gamut", m.log_decoding_NLog),
    "camera-dgamut-dlog": ("DJI D-Gamut", m.log_decoding_DJIDLog),
}


def derived(name):
    space = colour.RGB_COLOURSPACES[name].copy()
    space.use_derived_transformation_matrices(True)
    return space


AP0 = derived("ACES2065-1")
DWG = "dwg-intermediate"
CCT = "acescct"
WORKSPACES = {
    DWG: (derived("DaVinci Wide Gamut"), m.oetf_DaVinciIntermediate, m.oetf_inverse_DaVinciIntermediate),
    CCT: (derived("ACEScg"), m.log_encoding_ACEScct, m.log_decoding_ACEScct),
}

# Native, normalized camera codes, including sub-black components. The Sony
# pair has identical code values and controls but distinct camera primaries.
# Each comparison changes only the workspace or only the output transform.
CASES = [
    # name, camera, signal, EV, contrast, saturation, workspace, output, comparison
    ("grey", "camera-arri4-logc4", [0.2783958365482653] * 3, 0, 1, 1, DWG, "rec709", "pq-1000"),
    ("warm", "camera-arri4-logc4", [.405, .243, .17], .75, 1.15, .78, DWG, "rec709", "workspace"),
    ("cine", "camera-sgamut3cine-slog3", [.063, .46, .34], -.5, .93, 1.12, CCT, "pq-1000", "workspace"),
    ("sony", "camera-sgamut3-slog3", [.063, .46, .34], -.5, .93, 1.12, CCT, "pq-1000", "workspace"),
    ("desaturate", "camera-canon-clog3", [.46, .31, .24], 1, .91, 0, DWG, "hlg-1000", "workspace"),
    ("projection", "camera-redwide-log3g10", [.38, .28, .27], .5, 1.03, .97, CCT, "p3-dci", "dci-xyz"),
    ("hlg-clip", "camera-arri4-logc4", [.42944526, .36750578, .64569138], 0, 1, 1, CCT, "pq-1000", "hlg-1000"),
    ("hlg-dark", "camera-arri3-logc3", [.099, .101, .097], -.5, 1, 1, DWG, "hlg-1000", "pq-1000"),
    ("bmd-white-cat", "camera-blackmagic-bmfilm5", [.33, .47, .35], -.75, 1.04, .88, CCT, "p3-d65", None),
    ("canon-toe", "camera-canon-clog2", [.084, .196, .33], .25, .88, 1.22, DWG, "rec709", "workspace"),
    ("blue", "camera-vgamut-vlog", [.27, .44, .61], 1.25, 1.18, .92, DWG, "pq-1000", "pq-1000-2020"),
    ("peak", "camera-ngamut-nlog", [.72, .64, .44], 2.25, 1.38, 1.06, CCT, "pq-1000", "pq-4000"),
    ("d-log", "camera-dgamut-dlog", [.12, .415, .58], -.25, 1.07, 1.13, CCT, "rec709", None),
    ("outside-2020", "camera-arri4-logc4", [.448, .24, .05], 0, 1, 1, DWG, "p3-d65", "pq-1000"),
    ("half-limit", "camera-arri4-logc4", [.7, .38, .56], 0, 1.1, 1.25, CCT, "pq-4000-2020", "workspace"),
    ("neutral-grade", "camera-arri4-logc4", [.284, .36, .51], -1.25, 1, 1, DWG, "rec709", "workspace"),
]


def grade(rgb, camera, workspace, contrast, saturation):
    space, encode, decode = WORKSPACES[workspace]
    # Direct adapted RGB→RGB matrices independently check both XYZ handoffs.
    inputs = encode(colour.RGB_to_RGB(rgb, camera, space, "Bradford"))
    # Express saturation as a 3×3 mix towards achromatic mean. Contrast is
    # applied afterwards about the 18% pivot native to each log encoding.
    mix = saturation * np.eye(3) + (1 - saturation) * np.ones((3, 3)) / 3
    pivot = encode(.18)
    raw = pivot + contrast * (mix @ inputs - pivot)
    bounds = encode(np.array([-1., 1.]) * np.finfo(np.float16).max)
    output = np.clip(raw, *bounds)
    ap0 = colour.RGB_to_RGB(decode(output), space, AP0, "Bradford")
    return dict(input=inputs.tolist(), raw=raw.tolist(), output=output.tolist(),
                limited=not np.array_equal(raw, output), ap0=ap0.tolist())


def display(ap0, preset):
    view, encoding = monitor["PRESETS"][preset]
    if preset == "hlg-1000":
        codes = monitor["hlg_codes"]([ap0], view)
    else:
        codes = monitor["monitor_codes"]([ap0], view, encoding)
    xyz = monitor["measured_xyz"](codes, encoding)[0]
    light = colour.XYZ_to_RGB(xyz, "ITU-R BT.2020")
    # Some visible P3 colours cannot be expressed as nonnegative BT.2020.
    ictcp = None
    if np.all((light >= -1e-8) & (light <= 10000 + 1e-8)):
        ictcp = colour.RGB_to_ICtCp(light, method="ITU-R BT.2100-2 PQ").tolist()
    return dict(signal=codes[0].tolist(), xyzNits=xyz.tolist(), rec2020Nits=light.tolist(), ictcp=ictcp)


def evaluate(name, camera, signal, ev, contrast, saturation, workspace, target, comparison):
    gamut, decode = CAMERAS[camera]
    rgb = decode(signal)
    xyz = colour.RGB_to_XYZ(rgb, gamut, illuminant=D65, chromatic_adaptation_transform="Bradford")
    exposed = rgb * np.exp2(ev)
    work = grade(exposed, gamut, workspace, contrast, saturation)
    a = display(work["ap0"], target)
    other = b = delta = None
    if comparison == "workspace":
        other = grade(exposed, gamut, DWG if workspace == CCT else CCT, contrast, saturation)
        b = display(other["ap0"], target)
    elif comparison:
        b = display(work["ap0"], comparison)
    if b and a["ictcp"] is not None and b["ictcp"] is not None:
        delta = float(colour.difference.delta_E_ITP(np.array(a["ictcp"]), np.array(b["ictcp"])))
    return dict(
        name=name, camera=camera, log=signal, exposure=ev, contrast=contrast,
        saturation=saturation, workspace=workspace, target=target, comparison=comparison,
        decoded=xyz.tolist(), exposed=(xyz * np.exp2(ev)).tolist(),
        work=work, other=other, a=a, b=b, delta=delta,
    )


if __name__ == "__main__":
    # Colour's piecewise OETFs also evaluate log on the unused signed branch.
    with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
        cases = [evaluate(*case) for case in CASES]
    path = Path(__file__).resolve().parents[1] / "tests/reference/pipeline.json"
    data = dict(colour=colour.__version__, ocio=monitor["ocio"].__version__, cases=cases)
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")
    print("wrote", path)
