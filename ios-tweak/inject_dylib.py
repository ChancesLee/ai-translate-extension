#!/usr/bin/env python3
"""Safely inject an LC_LOAD_DYLIB load command into a 64-bit little-endian arm64 Mach-O binary."""
import struct
import sys

MH_MAGIC_64 = 0xFEEDFACF
LC_LOAD_DYLIB = 0x0C
LC_SEGMENT_64 = 0x19


def inject_dylib(binary_path: str, dylib_path: str) -> None:
    with open(binary_path, "rb") as f:
        data = bytearray(f.read())

    magic, cputype, cpusubtype, filetype, ncmds, sizeofcmds, flags, reserved = struct.unpack_from("<IIIIIIII", data, 0)
    if magic != MH_MAGIC_64:
        raise RuntimeError(f"Unsupported Mach-O magic: {hex(magic)}")

    header_size = 32
    offset = header_size
    first_section_offset = len(data)

    for _ in range(ncmds):
        cmd, cmdsize = struct.unpack_from("<II", data, offset)
        if cmd == LC_LOAD_DYLIB:
            name_offset = struct.unpack_from("<I", data, offset + 8)[0]
            raw_name = data[offset + name_offset : offset + cmdsize].split(b"\x00", 1)[0].decode("utf-8", "ignore")
            if raw_name == dylib_path:
                print(f"Already injected: {dylib_path}")
                return
        elif cmd == LC_SEGMENT_64:
            nsects = struct.unpack_from("<I", data, offset + 64)[0]
            sect_off = offset + 72
            for _ in range(nsects):
                sec_file_off = struct.unpack_from("<I", data, sect_off + 48)[0]
                if sec_file_off > 0 and sec_file_off < first_section_offset:
                    first_section_offset = sec_file_off
                sect_off += 80
        offset += cmdsize

    name_bytes = dylib_path.encode("utf-8") + b"\x00"
    cmd_header_size = 24
    raw_size = cmd_header_size + len(name_bytes)
    padded_size = (raw_size + 7) & ~7
    padding = b"\x00" * (padded_size - raw_size)

    end_of_cmds = header_size + sizeofcmds
    if end_of_cmds + padded_size > first_section_offset:
        raise RuntimeError(
            f"Not enough header padding: need {padded_size} bytes, available {first_section_offset - end_of_cmds}"
        )

    # Ensure target padding area is zeroed
    if any(b != 0 for b in data[end_of_cmds : end_of_cmds + padded_size]):
        raise RuntimeError("Header padding area is not zeroed; aborting to avoid binary corruption.")

    dylib_cmd = struct.pack(
        "<IIIIII",
        LC_LOAD_DYLIB,
        padded_size,
        cmd_header_size,  # name offset
        2,                # timestamp
        0x00010000,       # current_version 1.0.0
        0x00010000,       # compatibility_version 1.0.0
    ) + name_bytes + padding

    data[end_of_cmds : end_of_cmds + padded_size] = dylib_cmd
    struct.pack_into("<II", data, 16, ncmds + 1, sizeofcmds + padded_size)

    with open(binary_path, "wb") as f:
        f.write(data)

    print(f"Injected LC_LOAD_DYLIB ({padded_size} bytes): {dylib_path}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(f"Usage: {sys.argv[0]} <macho-binary> <dylib-install-path>", file=sys.stderr)
        sys.exit(1)
    inject_dylib(sys.argv[1], sys.argv[2])
