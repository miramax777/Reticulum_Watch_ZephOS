import Foundation
import CoreBluetooth
import Darwin

// Local fixture for the watch's NUS TX operation. CoreBluetooth supplies the CCCD.
final class TXControl: NSObject, CBPeripheralManagerDelegate {
    let name = "RNode T"
    let nus = CBUUID(string: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E")
    let tx: CBMutableCharacteristic
    var manager: CBPeripheralManager!
    var pending: [UUID: CBCentral] = [:]
    var publishing = false

    init(encrypted: Bool) {
        let properties: CBCharacteristicProperties = encrypted ? [.notify, .notifyEncryptionRequired] : .notify
        tx = CBMutableCharacteristic(type: CBUUID(string: "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"),
                                     properties: properties, value: nil, permissions: [])
        super.init()
    }

    func start() {
        print("Ожидание доступа к Bluetooth на Mac…")
        manager = CBPeripheralManager(delegate: self, queue: nil)
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        switch peripheral.state {
        case .poweredOn:
            guard !publishing else { return }
            publishing = true
            let service = CBMutableService(type: nus, primary: true)
            service.characteristics = [tx]
            peripheral.add(service)
        case .unknown, .resetting:
            pending.removeAll()
            publishing = false
        default:
            print("Bluetooth недоступен (state=\(peripheral.state.rawValue)). Проверьте питание и разрешение Bluetooth на Mac.")
            exit(1)
        }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        if let error = error { print("Ошибка публикации NUS: \(error)"); exit(1) }
        peripheral.startAdvertising([CBAdvertisementDataLocalNameKey: name, CBAdvertisementDataServiceUUIDsKey: [nus]])
    }

    func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: Error?) {
        if let error = error { print("Ошибка запуска рекламы: \(error)"); exit(1) }
        print(tx.properties.contains(.notifyEncryptionRequired) ? "TX требует шифрования." : "TX доступен без требования шифрования.")
        print("Mac объявляет \(name). На часах выберите это устройство и режим A. Для выхода нажмите Ctrl+C.")
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
        guard characteristic.uuid == tx.uuid else { return }
        print("Подписка TX принята на Mac.")
        sendSample(to: central)
    }

    func sendSample(to central: CBCentral) {
        if manager.updateValue(Data([0x54]), for: tx, onSubscribedCentrals: [central]) {
            pending.removeValue(forKey: central.identifier)
            print("Тестовый байт поставлен в очередь TX. Проверьте счётчик на часах.")
        } else {
            pending[central.identifier] = central
        }
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        for central in Array(pending.values) { sendSample(to: central) }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
        pending.removeValue(forKey: central.identifier)
        print("Подписка снята.")
    }
}

setbuf(stdout, nil)
// Both modes publish the same TX UUID on the same Mac. Keep the descriptor
// open for this process's lifetime, including while the terminal job is suspended.
let lockPath = FileManager.default.temporaryDirectory.appendingPathComponent("reticulim-tx-control.lock").path
let lockFD = open(lockPath, O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
guard lockFD >= 0 else { perror("TX control: open"); exit(1) }
guard flock(lockFD, LOCK_EX | LOCK_NB) == 0 else {
    if errno == EWOULDBLOCK {
        print("Другой тест RNode T уже запущен. Завершите его через Ctrl+C. Для приостановленного теста сначала используйте fg.")
    } else {
        perror("TX control: flock")
    }
    exit(1)
}
let control = TXControl(encrypted: CommandLine.arguments.dropFirst().first == "--encrypted")
control.start()
RunLoop.main.run()
