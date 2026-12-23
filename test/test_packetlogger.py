import io
from pathlib import Path
import runpy
import struct
import unittest


summarize = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                               "tools" / "summarize-pairing.py"))["summarize"]


def record(kind, data, ms, order=">"):
    return struct.pack(order + "III", len(data) + 9, 123, ms * 1000) + bytes([kind]) + data


def acl(body, handle=4, boundary=2):
    return struct.pack("<HH", handle | boundary << 12, len(body)) + body


def l2cap(body, cid=6):
    return struct.pack("<HH", len(body), cid) + body


class PacketLoggerTest(unittest.TestCase):
    def test_local_peripheral_comparison_and_no_payloads(self):
        request = bytes.fromhex("0101000d100b0b")
        response = bytes.fromhex("0201000d100202")
        check = l2cap(b"\x0d" + bytes(range(16)))
        for order in ("<", ">"):
            with self.subTest(order=order):
                packets = [
                    (3, acl(l2cap(request, cid=4))),  # Other channel.
                    (3, acl(l2cap(request))), (2, acl(l2cap(response))),
                    (3, acl(check[:7])), (2, acl(check, handle=5)),
                    (3, acl(check[7:], boundary=1)), (2, acl(check)),
                    (2, acl(l2cap(b"\x08" + b"private-metadata"))),
                    (1, bytes.fromhex("050400040013")),
                    (3, acl(l2cap(response))),  # Reused handle after disconnect.
                ]
                stream = io.BytesIO(b"".join(record(k, b, i, order)
                                             for i, (k, b) in enumerate(packets)))
                output = []
                self.assertEqual(summarize(stream, output.append), 1)
                self.assertEqual(output, [
                    "#1 +0 ms RX op=0x01 FEATURES io=1 oob=0 auth=0x0d size=16 init_dist=0x0b resp_dist=0x0b",
                    "#1 +1 ms TX op=0x02 FEATURES io=1 oob=0 auth=0x0d size=16 init_dist=0x02 resp_dist=0x02",
                    "#1 +4 ms RX op=0x0d DHKEY_CHECK", "#1 +5 ms TX op=0x0d DHKEY_CHECK",
                    "#1 +7 ms HCI DISCONNECTED reason=0x13",
                ])

    def test_timeout_outcome_and_unrelated_connection(self):
        packets = [
            (3, acl(l2cap(bytes.fromhex("0101000d100b0b")))),
            (0, bytes.fromhex("060403050013")),  # Different handle; no false diagnosis.
            (0, bytes.fromhex("060403040013")),
            (1, bytes.fromhex("050400040022")),
            (1, bytes.fromhex("080400040001")),  # Reused handle, no fresh pairing.
        ]
        output = []
        summarize(io.BytesIO(b"".join(record(k, b, i) for i, (k, b) in enumerate(packets))),
                  output.append)
        self.assertEqual(output[1:], [
            "#1 +2 ms HCI LOCAL_DISCONNECT reason=0x13",
            "#1 +3 ms HCI DISCONNECTED reason=0x22",
        ])

    def test_encryption_status_is_reported_without_claiming_bond_or_l4(self):
        for event, expected in (
                ("080400040001", "status=0x00 enabled=1"),
                ("59050004000110", "status=0x00 enabled=1 key_bytes=16"),
                ("080405040000", "status=0x05 enabled=0")):
            with self.subTest(event=event):
                stream = io.BytesIO(record(3, acl(l2cap(bytes.fromhex("0101000d100b0b"))), 0) +
                                    record(1, bytes.fromhex(event), 1))
                output = []
                self.assertEqual(summarize(stream, output.append), 1)
                self.assertEqual(output[1:], [f"#1 +1 ms HCI ENCRYPTION_CHANGE {expected}"])

    def test_missing_key_is_reported_without_claiming_fresh_pairing(self):
        other_link_reply = bytes.fromhex("1a20120600") + bytes(range(16))
        missing_key = bytes.fromhex("1b20025300")
        stream = io.BytesIO(record(0, other_link_reply, 0) + record(0, missing_key, 1))
        output = []
        self.assertEqual(summarize(stream, output.append), 0)
        self.assertEqual(output, ["HCI handle=0x0053 LTK Negative Reply · у Mac нет ключа для этого соединения"])

    def test_reconnection_and_incomplete_capture(self):
        # An Encryption Change event alone can also occur on a saved bond.
        event = record(1, bytes.fromhex("080400040001"), 0)
        self.assertEqual(summarize(io.BytesIO(event)), 0)
        with self.assertRaises(ValueError):
            summarize(io.BytesIO(event[:-1]))


if __name__ == "__main__":
    unittest.main()
