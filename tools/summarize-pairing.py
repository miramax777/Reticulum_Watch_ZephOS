"""Summarize fresh LE pairing on a Mac acting as a peripheral, from Apple .pklg."""
import argparse
import struct
import sys


def records(stream):
    order = None
    while header := stream.read(12):
        if len(header) != 12:
            raise ValueError("Оборван заголовок записи PacketLogger.")
        if order is None:
            # PacketLogger exists in both byte orders. Its first record is < 64 KiB.
            order = next((fmt for fmt in (">III", "<III")
                          if 8 <= struct.unpack(fmt, header)[0] < 65536), None)
            if order is None:
                raise ValueError("Ожидался файл PacketLogger (.pklg).")
        length, seconds, micros = struct.unpack(order, header)
        if not 8 <= length <= 512 * 1024 or micros >= 1_000_000:
            raise ValueError("Некорректный заголовок записи PacketLogger.")
        packet = stream.read(length - 8)
        if len(packet) != length - 8:
            raise ValueError("Оборвана запись PacketLogger.")
        if packet:
            yield seconds * 1_000_000 + micros, packet[0], packet[1:]


# LE SMP fixed channel. Only reconstruct the messages needed for comparison.
MESSAGES = {
    1: (7, "FEATURES"), 2: (7, "FEATURES"), 3: (17, "CONFIRM"),
    4: (17, "RANDOM"), 5: (2, "PAIRING_FAILED"), 12: (65, "PUBLIC_KEY"),
    13: (17, "DHKEY_CHECK"),
}


def smp_packet(data, direction, partial):
    if len(data) < 4:
        return
    flags, size = struct.unpack_from("<HH", data)
    handle = flags & 0xfff
    key = (handle, direction)
    saved = partial.pop(key, None)
    if size != len(data) - 4:
        return
    if ((flags >> 12) & 3) == 1:  # HCI ACL continuation
        if saved is None:
            return
        length, body = saved
        body += data[4:]
    else:
        if size < 4:
            return
        length, cid = struct.unpack_from("<HH", data, 4)
        if cid != 0x0006 or length not in (2, 7, 17, 65):
            return
        body = data[8:]
    if len(body) < length:
        partial[key] = length, body
    elif len(body) == length and body[0] in MESSAGES and MESSAGES[body[0]][0] == length:
        return handle, body


def summarize(stream, emit=print):
    sessions = {}
    partial = {}
    attempts = 0

    def link_event(handle, time, details):
        if handle in sessions:
            attempt, start = sessions[handle]
            emit(f"#{attempt} +{(time - start) // 1000} ms HCI {details}")

    for time, kind, data in records(stream):
        # LE Long Term Key Request Negative Reply contains only a handle.
        if kind == 0 and len(data) == 5 and data[:3] == b"\x1b\x20\x02":
            handle = int.from_bytes(data[3:5], "little")
            emit(f"HCI handle=0x{handle:04x} LTK Negative Reply · у Mac нет ключа для этого соединения")
            continue
        if kind == 0 and len(data) == 6 and data[:3] == b"\x06\x04\x03":
            handle = int.from_bytes(data[3:5], "little")
            link_event(handle, time, f"LOCAL_DISCONNECT reason=0x{data[5]:02x}")
            continue
        if kind == 1 and ((len(data) == 6 and data[:2] == b"\x08\x04") or
                          (len(data) == 7 and data[:2] == b"\x59\x05")):
            # Encryption Change v1/v2. This alone does not establish MITM protection or bonding.
            handle = int.from_bytes(data[3:5], "little")
            details = f"ENCRYPTION_CHANGE status=0x{data[2]:02x} enabled={data[5]}"
            if len(data) == 7:
                details += f" key_bytes={data[6]}"
            link_event(handle, time, details)
            continue
        if kind == 1 and len(data) == 6 and data[:3] == b"\x05\x04\x00":
            # Disconnection Complete. Handles can be reused for a different peer.
            handle = int.from_bytes(data[3:5], "little")
            link_event(handle, time, f"DISCONNECTED reason=0x{data[5]:02x}")
            sessions.pop(handle, None)
            for direction in ("RX", "TX"):
                partial.pop((handle, direction), None)
            continue
        if kind not in (2, 3):
            continue
        direction = "RX" if kind == 3 else "TX"  # from the Mac's point of view
        packet = smp_packet(data, direction, partial)
        if packet is None:
            continue
        handle, body = packet
        op = body[0]
        if op == 1 and direction == "RX":
            attempts += 1
            sessions[handle] = (attempts, time)
        if handle not in sessions:
            continue
        attempt, start = sessions[handle]
        details = MESSAGES[op][1]
        if op in (1, 2):
            io, oob, auth, size, init_dist, resp_dist = body[1:]
            details += (f" io={io} oob={oob} auth=0x{auth:02x} size={size}"
                        f" init_dist=0x{init_dist:02x} resp_dist=0x{resp_dist:02x}")
        elif op == 5:
            details += f" reason=0x{body[1]:02x}"
        emit(f"#{attempt} +{(time - start) // 1000} ms {direction} op=0x{op:02x} {details}")
    return attempts


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("pklg", help="файл, сохранённый PacketLogger")
    path = args.parse_args().pklg
    try:
        with open(path, "rb") as stream:
            count = summarize(stream)
    except (OSError, ValueError) as error:
        sys.exit(str(error))
    if not count:
        sys.exit("В записи нет входящего LE Pairing Request.")
