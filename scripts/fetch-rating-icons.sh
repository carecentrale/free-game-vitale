#!/bin/sh
# SPEC-148: download the six official rating icons from IARC and check them byte for byte.
# Run once from the repository root. Stops if any file differs from what the PM recorded.
set -e
B=https://web.iarcservices.com/Content/Images/Ratings
mkdir -p www/ratings
get() { curl -fsS -o "www/ratings/$2" "$B/$1"; echo "$3  www/ratings/$2" | sha256sum -c -; }
get ESRB_E10_68.png    esrb-e10.png    8e14e25c37e15245ac6612fa3faa2a4fde806b69b3e4222343662dd1ea25b73c
get PEGI_7_68.png      pegi-7.png      81538d6546065b661b12fc4b1e1c356996424b973f5b9dd8fa53c54b6ef94977
get USK_6_68.png       usk-6.png       055be769e0390356289a9b7dac1956aa0e44044dca3c452d91092b5671ac0499
get ACB_PG_68.png      acb-pg.png      218165172370b3a58769c8398dd8e3421d1dec74750c7b446339f5c8159e461c
get ClassInd_14_68.png classind-14.png 060428abf499ca63d5c23b6d7bec100ac1cba4bcc6f01092d325bedc582adbe9
get Generic_7_68.png   iarc-7.png      b81eab47e28442de96f588e3606d728f31bd4255ad216a73af4c147a04202479
