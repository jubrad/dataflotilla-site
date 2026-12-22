"""Host one short-lived, private S3 race. Requires boto3 and an AWS profile."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

import boto3
from botocore.config import Config

TURNS = 12
TTL = 900
LANES = "abc"


def move(room, lane, slot, step):
    return f"race1|{room}|{lane}|{slot:02}|{step}".encode()


def checksum(body):
    return base64.b64encode(hashlib.sha256(body).digest()).decode()


def invites(s3, bucket, room, directory):
    expires = int(time.time() + TTL) * 1000

    def sign(action, **params):
        return s3.generate_presigned_url(
            action, Params={"Bucket": bucket, **params}, ExpiresIn=TTL
        )

    def put(lane, slot, step):
        data = move(room, lane, slot, step)
        url = sign("put_object", Key=f"{room}/{lane}/{slot:02}", IfNoneMatch="*",
                   ContentLength=len(data), ChecksumSHA256=checksum(data))
        signed = parse_qs(urlsplit(url).query)["X-Amz-SignedHeaders"]
        if signed != ["content-length;host;if-none-match;x-amz-checksum-sha256"]:
            raise RuntimeError("Missing signed upload constraints")
        return url

    read = {
        lane: {
            "list": sign("list_objects_v2", Prefix=f"{room}/{lane}/", MaxKeys=TURNS),
            "get": [sign("get_object", Key=f"{room}/{lane}/{n:02}") for n in range(TURNS)],
        }
        for lane in LANES
    }
    for lane in LANES:
        write = [{step: put(lane, n, step) for step in (1, 3, 5)} for n in range(TURNS)]
        invite = dict(bucket=bucket, seat=lane, expires=expires, room=room, read=read, write=write)
        (directory / f"{lane}.invite.json").write_text(json.dumps(invite))
    return put


def configure(s3, bucket, origin):
    s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration={
        "BlockPublicAcls": True, "IgnorePublicAcls": True,
        "BlockPublicPolicy": True, "RestrictPublicBuckets": True,
    })
    s3.put_bucket_lifecycle_configuration(Bucket=bucket, LifecycleConfiguration={
        "Rules": [{"ID": "backstop", "Status": "Enabled", "Filter": {"Prefix": ""},
                   "Expiration": {"Days": 1}}]
    })
    s3.put_bucket_cors(Bucket=bucket, CORSConfiguration={"CORSRules": [{
        "AllowedOrigins": [origin], "AllowedMethods": ["GET", "PUT"],
        "AllowedHeaders": ["if-none-match", "x-amz-checksum-sha256", "content-type"],
        "MaxAgeSeconds": 300,
    }]})


def check_limits(put, room):
    body = move(room, "a", 0, 1)
    url = put("a", 0, 1)
    headers = {"If-None-Match": "*", "x-amz-checksum-sha256": checksum(body)}

    def attempt(link, data, status):
        try:
            with urlopen(Request(link, data=data, headers=headers, method="PUT"), timeout=10) as r:
                code = r.status
        except HTTPError as exc:
            code = exc.code
        if code != status:
            raise RuntimeError(f"Expected {status}, got {code}")

    attempt(url.replace("/a/00?", "/b/00?"), body, 403)
    attempt(url, body + b"x", 403)
    attempt(url, body[:-1] + b"9", 400)
    attempt(url, body, 200)
    attempt(url, body, 412)
    print("PASS Cross-lane, oversized, altered and duplicate writes rejected.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--page", default="http://127.0.0.1:8293/regatta.html")
    parser.add_argument("--test", action="store_true")
    args = parser.parse_args()
    page = urlsplit(args.page)
    if page.scheme != "https" and not (page.scheme == "http" and page.hostname == "127.0.0.1"):
        parser.error("Use HTTPS or loopback")
    os.umask(0o077)
    s3 = boto3.Session(profile_name=args.profile).client(
        "s3", region_name="us-east-1", endpoint_url="https://s3.us-east-1.amazonaws.com",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )
    room = secrets.token_hex(8)
    bucket = "skiff-regatta-" + secrets.token_hex(8)
    s3.create_bucket(Bucket=bucket)
    print("Temporary bucket", bucket, flush=True)
    try:
        configure(s3, bucket, f"{page.scheme}://{page.netloc}")
        with tempfile.TemporaryDirectory(prefix="regatta-") as tmp:
            directory = Path(tmp)
            put = invites(s3, bucket, room, directory)
            if args.test:
                check_limits(put, room)
                # Test fixture only. Participants never receive a bad-frame capability.
                (directory / "invalid").write_text(put("b", 1, 9))
                subprocess.run(["node", "regatta.test.mjs", tmp, args.page],
                               cwd=Path(__file__).resolve().parents[1], check=True, timeout=150)
                print("Objects after test", s3.list_objects_v2(Bucket=bucket)["KeyCount"])
            else:
                print("Open", args.page)
                print("Privately give each player one file from", tmp)
                print("Race closes in 15 minutes. Ctrl-C closes it early.", flush=True)
                time.sleep(TTL)
    finally:
        # Only the freshly allocated disposable race is eligible for cleanup.
        for item in s3.list_objects_v2(Bucket=bucket).get("Contents", []):
            s3.delete_object(Bucket=bucket, Key=item["Key"])
        s3.delete_bucket(Bucket=bucket)
        print("Removed temporary bucket", bucket)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
