// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "KernelBreach",
    platforms: [.macOS(.v26)],
    targets: [
        .executableTarget(
            name: "KernelBreach",
            // App code runs on the main thread unless you say otherwise.
            swiftSettings: [.defaultIsolation(MainActor.self)]
        )
    ]
)
