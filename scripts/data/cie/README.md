# CIE 1931 standard colorimetric observer

[CIE 2019, Colour-matching functions of CIE 1931 standard colorimetric observer](https://doi.org/10.25039/CIE.DS.xvudnb9b), International Commission on Illumination (CIE), Vienna, AT. The source is CIE 018:2019, Table 6.

[Original CSV](https://files.cie.co.at/Publications-datasets/CIE_xyz_1931_2deg.csv) · [Metadata and checksums](https://files.cie.co.at/Publications-datasets/CIE_xyz_1931_2deg.csv_metadata.json) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

The CSV uses LF line endings in Git. Its numbers are unchanged. The generator restores CRLF for the published checksum, then uses the 471 rows at 1 nm to produce the observer and a 5 nm subset in `src/data/spectral.json`. It normalizes XYZ to xy and computes the convex hull for `spectralLocus` in `src/data/gamuts.json`. The source table and these data are available under CC BY-SA 4.0. The source code retains the project licence.
