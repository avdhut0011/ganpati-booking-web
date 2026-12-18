"""Offline snapshot management. Run from backend."""
import argparse
from pathlib import Path
from app.services import backup

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("create")
    commands.add_parser("status")
    commands.add_parser("verify").add_argument("archive", type=Path)
    restore = commands.add_parser("restore")
    restore.add_argument("archive", type=Path)
    restore.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.command == "create":
        print(backup.create() or "Backup already running")
    elif args.command == "status":
        print(backup.status())
    elif args.command == "verify":
        backup.verify(args.archive)
        print("Checksums verified")
    else:
        backup.restore(args.archive, args.destination)
        print("Extracted to", args.destination)
