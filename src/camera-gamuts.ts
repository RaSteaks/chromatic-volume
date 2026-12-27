import Color from 'colorjs.io';
import { RGBColorSpace } from 'colorjs.io/fn';
import type { Vec3 } from './model';
import { D65_XY, invert, primariesMatrix } from './science/linear';
// Published camera matrices catalogued in Colour Science 0.4.4.
// Inverses are calculated from the forward matrix to avoid vendor rounding drift.
// References and normalized-code conventions are documented in docs/COLOR-SCIENCE.md.
const definitions: {
  id: string;
  name: string;
  white: Vec3;
  toXYZ: [Vec3, Vec3, Vec3];
  fromXYZ: [Vec3, Vec3, Vec3];
}[] = [
  {
    id: 'camera-arri3',
    name: 'ARRI Wide Gamut 3',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.638008, 0.214704, 0.097744],
      [0.291954, 0.823841, -0.115795],
      [0.002798, -0.067034, 1.153294],
    ],
    fromXYZ: [
      [1.7890645380250396, -0.4825338164657717, -0.20007502638735097],
      [-0.6398487417710288, 1.3964000995316803, 0.19443223058555612],
      [-0.04153097400426362, 0.08233495872733049, 0.8788681637716871],
    ],
  },
  {
    id: 'camera-arri4',
    name: 'ARRI Wide Gamut 4',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.7048583204, 0.1297602952, 0.1158373115],
      [0.2545241764, 0.7814777327, -0.0360019091],
      [0.0, 0.0, 1.0890577508],
    ],
    fromXYZ: [
      [1.509215472280449, -0.2505973452716377, -0.16881147532653035],
      [-0.4915454516728784, 1.3612455459708712, 0.09728294200453211],
      [0.0, 0.0, 0.9182249511244194],
    ],
  },
  {
    id: 'camera-sgamut3',
    name: 'S-Gamut3',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.7064827132, 0.1288010498, 0.1151721641],
      [0.2709796708, 0.7866064112, -0.057586082],
      [-0.0096778454, 0.0046000375, 1.0941355587],
    ],
    fromXYZ: [
      [1.5073998990431192, -0.24582213740524178, -0.1716116808433192],
      [-0.518151727064552, 1.3553912409400368, 0.125878668128357],
      [0.015511698179580993, -0.007872771439249991, 0.9119163655330014],
    ],
  },
  {
    id: 'camera-sgamut3cine',
    name: 'S-Gamut3.Cine',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.5990839208, 0.2489255161, 0.1024464902],
      [0.2150758201, 0.8850685017, -0.1001443219],
      [-0.0320658495, -0.0276583907, 1.148781991],
    ],
    fromXYZ: [
      [1.846778969147029, -0.5259861229282461, -0.21054521142275334],
      [-0.444153262865373, 1.259442902857083, 0.14939997294040594],
      [0.04085542111307653, 0.015640889355356992, 0.868207248697832],
    ],
  },
  {
    id: 'camera-canon',
    name: 'Cinema Gamut',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.7160496465515205, 0.12968347787573964, 0.10472280262441158],
      [0.2612613575255548, 0.8696421457549598, -0.13090350328051448],
      [-0.009676346575020556, -0.2364816361263487, 1.3352157334612478],
    ],
    fromXYZ: [
      [1.4898182749321833, -0.2608959021837416, -0.14242652177740084],
      [-0.4581665744692729, 1.2616277830502278, 0.15962363162996532],
      [-0.0703496677225017, 0.2215576672256381, 0.7761816036271039],
    ],
  },
  {
    id: 'camera-vgamut',
    name: 'V-Gamut',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.679644, 0.152211, 0.1186],
      [0.260686, 0.774894, -0.03558],
      [-0.00931, -0.004612, 1.10298],
    ],
    fromXYZ: [
      [1.589012923567785, -0.31320394337041346, -0.18096495769665685],
      [-0.5340545417374055, 1.3960122436883715, 0.10245787256386202],
      [0.011179396518452884, 0.003193602563158189, 0.9055356869137324],
    ],
  },
  {
    id: 'camera-redwide',
    name: 'REDWideGamutRGB',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.735275, 0.068609, 0.146571],
      [0.286694, 0.842979, -0.129673],
      [-0.079681, -0.347343, 1.516082],
    ],
    fromXYZ: [
      [1.412806612336158, -0.17752236616704917, -0.15177037638116067],
      [-0.48620318583506894, 1.290696210836872, 0.15740028369104153],
      [-0.037138775804971595, 0.2863757595579626, 0.6876796053100493],
    ],
  },
  {
    id: 'camera-blackmagic',
    name: 'Blackmagic Wide Gamut',
    white: [0.9504174680091128, 1.0, 1.0888079914609918],
    toXYZ: [
      [0.6065303722131459, 0.2204080953375982, 0.12347900045836878],
      [0.26798940707297414, 0.8327308786223493, -0.1007202856953232],
      [-0.029442166015309742, -0.08661060696630066, 1.2048607644426022],
    ],
    fromXYZ: [
      [1.8663823403522926, -0.5183973428703209, -0.23460980943156387],
      [-0.6003424924985552, 1.3781489624976893, 0.17673183028613085],
      [0.0024519937381308975, 0.08639967419752269, 0.8369427073175155],
    ],
  },
  {
    id: 'camera-ngamut',
    name: 'N-Gamut',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.636958048301291, 0.1446169035862084, 0.16888097516417208],
      [0.2627002120112669, 0.6779980715188711, 0.05930171646986195],
      [4.994106574466073e-17, 0.028072693049087445, 1.0609850577107909],
    ],
    fromXYZ: [
      [1.7166511879712687, -0.35567078377639255, -0.2533662813736599],
      [-0.6666843518324889, 1.6164812366349386, 0.01576854581391114],
      [0.01763985744531079, -0.04277061325780853, 0.9421031212354739],
    ],
  },
  {
    id: 'camera-dgamut',
    name: 'DJI D-Gamut',
    white: [0.9504559270516716, 1.0, 1.0890577507598784],
    toXYZ: [
      [0.6482, 0.194, 0.1082],
      [0.283, 0.8132, -0.0962],
      [-0.0183, -0.0832, 1.1903],
    ],
    fromXYZ: [
      [1.725617271295442, -0.4312846146318844, -0.19171752388620866],
      [-0.6023708376855555, 1.3905137669530383, 0.16713765354823107],
      [-0.015574609452013468, 0.09056392250922397, 0.8488594657549319],
    ],
  },
];
for (const gamut of definitions)
  Color.Space.register(
    new RGBColorSpace({
      id: gamut.id,
      name: gamut.name,
      white: gamut.white,
      referred: 'scene',
      M: { toXYZ: gamut.toXYZ, fromXYZ: gamut.fromXYZ },
    }),
  );
export const cameraGamuts = definitions.map(({ id, name }) => ({ id, name }));

// Register working gamuts here too, so LUT-only callers can resolve them
// without importing the visualisation targets and their appearance models.
// Blackmagic Design, DaVinci Wide Gamut and DaVinci Intermediate.
export const DWG_TO_XYZ = primariesMatrix(
  [
    [0.8, 0.313],
    [0.1682, 0.9877],
    [0.079, -0.1155],
  ],
  D65_XY,
);
// SMPTE ST 2065-1 AP0. The negative blue y is intentional. AP0 and AP1
// share the Academy white (x = .32168, y = .33767) before adaptation.
const AP0_TO_XYZ = primariesMatrix(
  [
    [0.7347, 0.2653],
    [0, 1],
    [0.0001, -0.077],
  ],
  [0.32168, 0.33767],
);
const workingSpaces = [
  {
    id: 'dwg-linear',
    name: 'DaVinci Wide Gamut · D65',
    white: 'D65',
    toXYZ: DWG_TO_XYZ,
  },
  {
    id: 'aces2065-1',
    name: 'ACES2065-1 · AP0 · D60',
    white: Color.Space.get('acescg').white,
    toXYZ: AP0_TO_XYZ,
  },
];
for (const { id, name, white, toXYZ } of workingSpaces)
  Color.Space.register(
    new RGBColorSpace({
      id,
      name,
      white,
      referred: 'scene',
      // The scene-linear AP0 interchange representation can carry both
      // negative components and highlights outside the sampled unit cube.
      coords:
        id === 'aces2065-1'
          ? {
              r: { refRange: [0, 1] },
              g: { refRange: [0, 1] },
              b: { refRange: [0, 1] },
            }
          : undefined,
      M: { toXYZ, fromXYZ: invert(toXYZ) },
    }),
  );
export const workingGamuts = workingSpaces.map(({ id, name }) => ({
  id,
  name,
}));
