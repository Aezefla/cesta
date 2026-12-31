import UIKit
import WebKit
import Vision
import VisionKit
import PhotosUI
import QuickLook
import UniformTypeIdentifiers
import PDFKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default", sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: scene)
        let main = MainController()
        window?.rootViewController = main
        window?.makeKeyAndVisible()
        if let item = options.shortcutItem { main.start(shortcut: item.type) }
        if let url = options.urlContexts.first?.url { main.start(opening: url) }
    }
    private var main: MainController? { window?.rootViewController as? MainController }
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let url = contexts.first?.url { main?.start(opening: url) }
    }
    func windowScene(_ windowScene: UIWindowScene, performActionFor item: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        main?.start(shortcut: item.type)
        completionHandler(true)
    }
}

/// Muestra la interfaz (carpeta www) y le presta lo que solo puede hacer el iPhone.
final class MainController: UIViewController {
    typealias Reply = (Any?, String?) -> Void

    private var web: WKWebView!
    private var lightBar = false
    private var waiting: Reply?          // respuesta pendiente del escáner, las fotos o el selector de archivos
    private var previewURL: URL?
    private let store = Store()
    private var pageReady = false
    private var pendingScript: String?   // lo que hay que hacer en cuanto cargue la interfaz
    private var openedURL: URL?

    override var preferredStatusBarStyle: UIStatusBarStyle { lightBar ? .lightContent : .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "app")
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.navigationDelegate = self
        view.backgroundColor = .systemBackground
        view.addSubview(web)
        loadPage()
    }

    private func loadPage() {
        guard let folder = Bundle.main.url(forResource: "www", withExtension: nil) else { return }
        web.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
    }

    // MARK: Entrar desde el icono o desde otra app

    func start(shortcut: String) { run(shortcut == "scan" ? "grab('scan')" : "A.tab('lista')") }
    func start(opening url: URL) {
        openedURL = url
        run("grab('opened')")
    }
    private func run(_ script: String) {
        guard pageReady else { pendingScript = script; return }
        web.evaluateJavaScript(script + ";0", completionHandler: nil)
    }

    /// Muestra una pantalla del sistema, cerrando antes la que hubiera.
    private func show(_ controller: UIViewController) {
        if let open = presentedViewController {
            open.dismiss(animated: false) { self.present(controller, animated: true) }
        } else { present(controller, animated: true) }
    }

    // MARK: Leer tickets

    private func answer(_ value: Any?, _ error: String? = nil) {
        let reply = waiting
        waiting = nil
        reply?(value, error)
    }

    private func scan(_ reply: @escaping Reply) {
        guard VNDocumentCameraViewController.isSupported else {
            return reply(nil, "este dispositivo no tiene escáner, usa Fotos")
        }
        answer(nil)
        waiting = reply
        let camera = VNDocumentCameraViewController()
        camera.delegate = self
        show(camera)
    }

    private func pick(_ reply: @escaping Reply) {
        answer(nil)
        waiting = reply
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = 6
        config.selection = .ordered
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        show(picker)
    }

    func read(_ images: [UIImage]) {
        guard !images.isEmpty else { return answer(nil, "no se ha podido abrir la foto") }
        web.evaluateJavaScript("busy(true)", completionHandler: nil)
        let store = self.store
        DispatchQueue.global(qos: .userInitiated).async {
            var pages: [[[String: Any]]] = []
            var photos: [String] = []
            var failure: String?
            do {
                for image in images {
                    try autoreleasepool {
                        let flat = image.flattened(maxWidth: 2200)
                        pages.append(try TextReader.read(flat))
                        photos.append(try store.savePhoto(flat))
                    }
                }
            } catch {
                failure = error.localizedDescription
                store.deletePhotos(photos)
            }
            let result: [String: Any] = ["pages": pages, "photos": photos]
            let message = failure
            DispatchQueue.main.async {
                self.answer(message == nil ? result : nil, message)
            }
        }
    }

    /// Vuelve a leer las fotos ya guardadas de un ticket, sin crear otras nuevas.
    private func reread(_ ids: [String], _ reply: @escaping Reply) {
        let urls = ids.map { store.photoURL($0) }
        DispatchQueue.global(qos: .userInitiated).async {
            var pages: [[[String: Any]]] = []
            for url in urls {
                autoreleasepool {
                    if let image = UIImage(contentsOfFile: url.path), let lines = try? TextReader.read(image) { pages.append(lines) }
                }
            }
            let result: [String: Any] = ["pages": pages]
            DispatchQueue.main.async { reply(result, nil) }
        }
    }

    // MARK: Compartir y abrir

    private func share(_ args: [String: Any], _ reply: @escaping Reply) {
        guard let text = args["data"] as? String else { return reply(nil, "no hay nada que enviar") }
        var item: Any = text
        if let name = args["name"] as? String {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
            do { try Data(text.utf8).write(to: url, options: .atomic) } catch { return reply(nil, error.localizedDescription) }
            item = url
        }
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        present(sheet, animated: true)
        reply(true, nil)
    }

    private func importFile(_ types: [UTType], _ reply: @escaping Reply) {
        answer(nil)
        waiting = reply
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        picker.delegate = self
        show(picker)
    }

    private func showPhoto(_ id: String, _ reply: @escaping Reply) {
        let url = store.photoURL(id)
        guard FileManager.default.fileExists(atPath: url.path) else { return reply(nil, "la foto no existe") }
        previewURL = url
        let preview = QLPreviewController()
        preview.dataSource = self
        present(preview, animated: true)
        reply(true, nil)
    }
}

// MARK: - Mensajes de la interfaz

extension MainController: WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard let args = message.body as? [String: Any], let cmd = args["cmd"] as? String else {
            return reply(nil, "mensaje no válido")
        }
        switch cmd {
        case "load":
            do { reply(try store.load() ?? NSNull(), nil) } catch { reply(nil, error.localizedDescription) }
        case "save":
            store.save(args["data"] as? String ?? "") { error in reply(error == nil ? true : nil, error) }
        case "scan": scan(reply)
        case "pick": pick(reply)
        case "photo": showPhoto(args["id"] as? String ?? "", reply)
        case "delPhotos": store.deletePhotos(args["ids"] as? [String] ?? []); reply(true, nil)
        case "reread": reread(args["ids"] as? [String] ?? [], reply)
        case "share": share(args, reply)
        case "import": importFile([.json], reply)
        case "file": importFile([.pdf, .image], reply)
        case "opened":
            guard let url = openedURL else { return reply(nil, nil) }
            openedURL = nil
            answer(nil)
            waiting = reply
            readFile(url)
        case "awake": UIApplication.shared.isIdleTimerDisabled = args["on"] as? Bool ?? false; reply(true, nil)
        case "info": Expiry.info { reply($0, nil) }
        case "remind": Expiry.askAndSchedule { reply($0, nil) }
        case "tap": UISelectionFeedbackGenerator().selectionChanged(); reply(true, nil)
        case "bar":
            lightBar = args["light"] as? Bool ?? false
            setNeedsStatusBarAppearanceUpdate()
            reply(true, nil)
        default: reply(nil, "orden desconocida: \(cmd)")
        }
    }
}

extension MainController: WKNavigationDelegate {
    // iOS puede cerrar la vista web por falta de memoria: se vuelve a cargar con lo guardado.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { pageReady = false; loadPage() }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        if let script = pendingScript {
            pendingScript = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.run(script) }
        }
        #if DEBUG
        runTestArguments()
        #endif
    }

    #if DEBUG
    // Solo para la prueba automática: `-ticket foto.jpg` lee una foto, `-demo` abre los datos de ejemplo.
    private func runTestArguments() {
        let args = ProcessInfo.processInfo.arguments
        if args.contains("-demo") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.web.evaluateJavaScript(args.contains("-graficos") ? "demoOn();document.querySelector('.donut').scrollIntoView();0" : "demoOn();0", completionHandler: nil) }
        }
        if let i = args.firstIndex(of: "-ticket"), i + 1 < args.count {
            let path = args[i + 1]
            waiting = { value, error in
                let json = (value.flatMap { try? JSONSerialization.data(withJSONObject: $0) }).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
                self.web.evaluateJavaScript("busy(false);fromScan(\(json));JSON.stringify({store:$('#eS').value,date:$('#eD').value,total:$('#eT').value,items:readItems(),rows:window.lastRows})") { out, err in
                    let text = (out as? String) ?? "ERROR \(error ?? "") \(String(describing: err))"
                    let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("prueba.json")
                    try? Data(text.utf8).write(to: url)
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.readFile(URL(fileURLWithPath: path)) }
        }
    }
    #endif
}

// MARK: - Escáner, fotos, archivos y vista previa

extension MainController: VNDocumentCameraViewControllerDelegate {
    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let images = (0..<scan.pageCount).map { scan.imageOfPage(at: $0) }
        controller.dismiss(animated: true) { self.read(images) }
    }
    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true) { self.answer(nil) }
    }
    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true) { self.answer(nil, error.localizedDescription) }
    }
}

extension MainController: PHPickerViewControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard !results.isEmpty else { return answer(nil) }
        let group = DispatchGroup()
        var images = [Int: UIImage]()
        for (i, result) in results.enumerated() where result.itemProvider.canLoadObject(ofClass: UIImage.self) {
            group.enter()
            result.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in
                let image = object as? UIImage
                DispatchQueue.main.async {
                    images[i] = image
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { self.read(images.sorted { $0.key < $1.key }.map(\.value)) }
    }
}

extension MainController: UIDocumentPickerDelegate {
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else { return answer(nil) }
        if url.pathExtension.lowercased() != "json" {
            controller.dismiss(animated: true)
            return readFile(url)
        }
        do { answer(try String(contentsOf: url, encoding: .utf8)) } catch { answer(nil, error.localizedDescription) }
    }
    /// Lee un PDF o una imagen que llega como archivo.
    func readFile(_ url: URL) {
        let secured = url.startAccessingSecurityScopedResource()
        defer {
            if secured { url.stopAccessingSecurityScopedResource() }
            if url.path.contains("/Inbox/") { try? FileManager.default.removeItem(at: url) }
        }
        if let pdf = PDFDocument(url: url) {
            guard !pdf.isLocked else { return answer(nil, "el PDF tiene contraseña") }
            read((0..<min(pdf.pageCount, 8)).compactMap { pdf.page(at: $0)?.ticketImage() })
        } else if let data = try? Data(contentsOf: url), let image = UIImage(data: data) {
            read([image])
        } else { answer(nil, "ese archivo no es un ticket en PDF ni una imagen") }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { answer(nil) }
}

extension MainController: QLPreviewControllerDataSource {
    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { previewURL == nil ? 0 : 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        previewURL! as NSURL
    }
}
