import Foundation
import CoreBluetooth

// Accept a four-digit RNode ID or an explicit advertising name.
func targetName(_ input: String) -> String {
    let name = input.trimmingCharacters(in: .whitespacesAndNewlines)
    let words = name.split(whereSeparator: { $0.isWhitespace })
    guard words.count == 1 || (words.count == 2 && words[0].lowercased() == "rnode"),
          let last = words.last else { return name }
    let id = last.uppercased()
        .replacingOccurrences(of: "А", with: "A")
        .replacingOccurrences(of: "В", with: "B")
        .replacingOccurrences(of: "С", with: "C")
        .replacingOccurrences(of: "Е", with: "E")
    guard id.count == 4 && id.allSatisfy({ "0123456789ABCDEF".contains($0) }) else { return name }
    return "RNode " + id
}

// A Mac-side control for the Bip 6 test. The only GATT operation that changes
// peripheral state is enabling notifications on the NUS TX characteristic.
final class Probe: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    let target: String
    let scanOnly: Bool
    let nus = CBUUID(string: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E")
    let tx = CBUUID(string: "6E400003-B5A3-F393-E0A9-E50E24DCCA9E")
    var central: CBCentralManager!
    var peer: CBPeripheral?
    var timer: Timer?
    var result: Int32?
    var seen = Set<UUID>()
    var nusSeen = Set<UUID>()

    init(target: String, scanOnly: Bool) {
        self.target = target
        self.scanOnly = scanOnly
        super.init()
    }

    func start() {
        waitFor("доступ к Bluetooth", seconds: 60)
        central = CBCentralManager(delegate: self, queue: nil)
    }

    func waitFor(_ stage: String, seconds: TimeInterval = 20) {
        timer?.invalidate()
        print("Ожидание: \(stage)")
        timer = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { _ in
            if self.scanOnly && self.central?.isScanning == true {
                self.central.stopScan()
                print("Устройств в эфире: \(self.seen.count), с UUID Nordic UART: \(self.nusSeen.count).")
            }
            self.finish("Тайм-аут: \(stage)", status: 1)
        }
    }

    func finish(_ message: String, status: Int32) {
        guard result == nil else { return }
        result = status
        timer?.invalidate()
        print(message)
        if let p = peer, p.state == .connected || p.state == .connecting {
            central.cancelPeripheralConnection(p)
            // Allow CoreBluetooth to close the link even if its callback is delayed.
            timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: false) { _ in exit(status) }
        } else {
            exit(status)
        }
    }

    func failed(_ error: Error, stage: String) {
        let e = error as NSError
        finish("\(stage): \(e.domain) code=\(e.code) · \(e.localizedDescription)", status: 1)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard result == nil else { return }
        switch central.state {
        case .poweredOn:
            guard peer == nil else { return }
            if scanOnly && central.retrieveConnectedPeripherals(withServices: [nus]).contains(where: {
                $0.name?.caseInsensitiveCompare(target) == .orderedSame
            }) {
                print("macOS уже видит активное соединение с \(target).")
            }
            waitFor("реклама \(target)")
            central.scanForPeripherals(withServices: nil, options: scanOnly ? [CBCentralManagerScanOptionAllowDuplicatesKey: true] : nil)
        case .unknown, .resetting: break
        case .unauthorized: finish("macOS: нет разрешения Bluetooth у терминала или утилиты", status: 2)
        case .poweredOff: finish("macOS: Bluetooth выключен", status: 2)
        default: finish("macOS: состояние Bluetooth \(central.state.rawValue)", status: 2)
        }
    }

    func centralManager(_ central: CBCentralManager, didDiscover p: CBPeripheral,
                        advertisementData: [String: Any], rssi: NSNumber) {
        let advertisedName = advertisementData[CBAdvertisementDataLocalNameKey] as? String
        let name = advertisedName ?? p.name
        if scanOnly {
            seen.insert(p.identifier)
            let services = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
            if services.contains(nus) && nusSeen.insert(p.identifier).inserted {
                print("Реклама Nordic UART, имя в пакете: \(advertisedName ?? "нет"), RSSI \(rssi) dBm.")
            }
        }
        guard result == nil, peer == nil, let name = name, name.caseInsensitiveCompare(target) == .orderedSame else { return }
        print("Найден \(name), RSSI \(rssi) dBm")
        central.stopScan()
        if scanOnly {
            let services = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
            finish("BLE-реклама принята. Имя в рекламе: \(advertisedName ?? "нет"); UUID NUS: \(services.contains(nus)).", status: 0)
            return
        }
        peer = p
        p.delegate = self
        waitFor("соединение")
        central.connect(p)
    }

    func centralManager(_ central: CBCentralManager, didConnect p: CBPeripheral) {
        guard result == nil else { return }
        print("BLE: соединено")
        waitFor("сервис Nordic UART")
        p.discoverServices([nus])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        if let e = error { failed(e, stage: "Подключение") }
        else { finish("Подключение отклонено без кода", status: 1) }
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        if let code = result { exit(code) }
        if let e = error { failed(e, stage: "Разрыв BLE") }
        else { finish("Разрыв BLE без кода", status: 1) }
    }

    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        guard result == nil else { return }
        if let e = error { return failed(e, stage: "Поиск NUS") }
        guard let service = p.services?.first(where: { $0.uuid == nus }) else {
            return finish("В GATT отсутствует сервис NUS", status: 1)
        }
        waitFor("характеристика NUS TX")
        p.discoverCharacteristics([tx], for: service)
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard result == nil else { return }
        if let e = error { return failed(e, stage: "Поиск TX") }
        guard let c = service.characteristics?.first(where: { $0.uuid == tx }),
              c.properties.contains(.notify) || c.properties.contains(.indicate) else {
            return finish("Уведомления TX недоступны", status: 1)
        }
        let hint: String
        switch target.lowercased() {
        case "rnode p4", "rnode s4", "rnode k4", "rnode l3":
            hint = "при PIN_INPUT в USB-терминале введите туда 6 цифр из окна macOS и нажмите Enter (25 с, без эха); кнопка USER не используется"
        case "rnode z":
            hint = "сверьте число на Mac со строкой COMPARE в USB-терминале, подтвердите на Mac и нажмите USER на плате"
        case "rnode cmp":
            hint = "при INPUT requested введите код с экрана Mac в USB-терминал платы; при Compare with watch сверьте числа и подтвердите на обеих сторонах"
        default:
            hint = "если macOS запросит PIN, введите код текущей сессии"
        }
        waitFor("подписка TX · " + hint, seconds: 60)
        p.setNotifyValue(true, for: c)
    }

    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        guard result == nil, c.uuid == tx else { return }
        if let e = error { return failed(e, stage: "Подписка TX") }
        finish("NUS TX isNotifying=\(c.isNotifying)", status: c.isNotifying ? 0 : 1)
    }
}

var args = Array(CommandLine.arguments.dropFirst())
let scanOnly = args.first == "--scan-only"
if scanOnly { args.removeFirst() }
guard args.count == 1, !args[0].hasPrefix("--") else {
    print("Укажите [--scan-only] и ID или рекламное имя ноды, например A7BB")
    exit(2)
}
setbuf(stdout, nil)
let probe = Probe(target: targetName(args[0]), scanOnly: scanOnly)
probe.start()
RunLoop.main.run()
