#!/usr/bin/env bash
# Pulls official images for CI, e.g. `ci-pull-images.sh postgres:16 node:22-slim`.
#
# The address everything here uses is the AWS mirror. Its limit on anonymous
# pulls is shared with whoever else is on the same runner address, so a job can
# be refused through no fault of its own. Google's mirror of the same official
# images then stands in, and the image gets the AWS name: neither the Dockerfile
# nor the compose file has to know about it.
set -euo pipefail

primary=public.ecr.aws/docker/library
fallback=mirror.gcr.io/library

for image in "$@"; do
  for attempt in 1 2 3; do
    if docker pull --quiet "${primary}/${image}"; then
      break
    fi
    echo "::warning::${primary}/${image} was refused, trying ${fallback}"
    if docker pull --quiet "${fallback}/${image}"; then
      docker tag "${fallback}/${image}" "${primary}/${image}"
      break
    fi
    if [ "${attempt}" = 3 ]; then
      echo "::error::neither mirror gave ${image}"
      exit 1
    fi
    sleep "${CI_PULL_PAUSE:-15}"
  done
done
