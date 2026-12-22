# Bundle audit — 22 Dec 2026

Measured from the current Expo web export. The trade-journey route chunk is 3,728 bytes, not 3.7 MB.

## First load

| File | Raw bytes | Gzip bytes |
|---|---:|---:|
| `__expo-metro-runtime-*.js` | 3,751 | 1,554 |
| `__common-*.js` | 359,158 | 90,817 |
| `entry-*.js` | 1,114,244 | 294,014 |
| `trade-journey-*.js` | 3,728 | 1,554 |
| Captain `assets/index.js` | 293,028 | 87,185 |
| **Sum** | **1,773,909** | **475,121** |

Captain is an iframe artifact. It is not inside the trade-journey chunk.

## Trade-journey chunk top contributors

| Bytes | Module |
|---:|---|
| 1,943 | trade-journey screen |
| 1,784 | CaptainIgnitionFrame |

## Entry top 10

| Bytes | Module |
|---:|---|
| 204,324 | react-dom-client.production.js |
| 27,305 | metro-module, path stripped |
| 12,320 | metro-module, path stripped |
| 9,960 | metro-module, path stripped |
| 9,462 | metro-module, path stripped |
| 8,786 | expo-router |
| 8,494 | metro-module, path stripped |
| 8,025 | react.production.js |
| 7,849 | metro-module, path stripped |
| 7,811 | ./_layout.tsx |

## Safe win

nginx gzip for JavaScript. Uncompressed entry size stays 1,114,244 until a later Metro split. Parked plan: `docs/bundle-split-plan.md`.
