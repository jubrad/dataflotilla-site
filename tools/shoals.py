"""Host a two-player Hidden Shoals series in a temporary private S3 bucket."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from urllib.parse import urlsplit, parse_qs

import boto3
from botocore.config import Config
from regatta import configure

TTL = 1800
CASTS = 11
PAGE = 'https://jubrad.github.io/dataflotilla-preview/shoals.html'


def invitations(s3, bucket, room, count, directory):
    deadline = int(time.time() + TTL) * 1000

    def sign(method, **params):
        return s3.generate_presigned_url(method, Params=dict(Bucket=bucket, **params), ExpiresIn=TTL)

    listing = sign("list_objects_v2", Prefix=f"{room}/play/", MaxKeys=count * (4 + CASTS * 2))
    invites = [dict(room=room, bucket=bucket, seat=i, expires=deadline,
                    list=listing, rounds=[]) for i in range(2)]
    for n in range(count):
        keeper = n % 2
        slots = {"board": keeper, "ready": keeper, "reveal": keeper, "again0": 0, "again1": 1}
        for i in range(CASTS):
            slots[f"cast{i}"] = 1 - keeper
            slots[f"reply{i}"] = keeper
        for player in invites:
            player["rounds"].append({"get": {}, "put": {}})
        for name, owner in slots.items():
            prefix = "private" if name == "board" else "play"
            key = f"{room}/{prefix}/{n}-{name}"
            read = sign("get_object", Key=key)
            write = sign("put_object", Key=key, ContentLength=128, IfNoneMatch="*")
            if parse_qs(urlsplit(write).query)["X-Amz-SignedHeaders"] != ["content-length;host;if-none-match"]:
                raise RuntimeError("Missing upload constraints")
            for i, player in enumerate(invites):
                access = player["rounds"][n]
                if i == owner:
                    access["put"][name] = write
                if name != "board" or i == keeper:
                    access["get"][name] = read
    for i, player in enumerate(invites):
        (directory / f"player-{i+1}.invite.json").write_text(json.dumps(player))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--page", default=PAGE)
    parser.add_argument("--rounds", default=6, choices=range(2, 7), type=int)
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
    bucket = "shoals-" + secrets.token_hex(8)
    s3.create_bucket(Bucket=bucket)
    print("Temporary bucket", bucket, flush=True)
    try:
        configure(s3, bucket, f"{page.scheme}://{page.netloc}")
        with tempfile.TemporaryDirectory(prefix="shoals-") as tmp:
            invitations(s3, bucket, room, args.rounds, Path(tmp))
            if args.test:
                subprocess.run(["node", "shoals.test.mjs", tmp, args.page],
                               cwd=Path(__file__).resolve().parents[1], check=True, timeout=300)
            else:
                print("Open", args.page)
                print("Send one private invite per player from", tmp)
                print("Expires in 30 minutes. Ctrl-C closes early.", flush=True)
                time.sleep(TTL)
    finally:
        for item in s3.list_objects_v2(Bucket=bucket).get("Contents", []):
            s3.delete_object(Bucket=bucket, Key=item["Key"])
        s3.delete_bucket(Bucket=bucket)
        print("Removed temporary bucket", bucket)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
