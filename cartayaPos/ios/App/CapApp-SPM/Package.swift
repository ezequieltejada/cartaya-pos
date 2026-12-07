// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v14)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "7.6.11"),
        .package(name: "CapacitorApp", path: "../../../node_modules/.bun/@capacitor+app@7.1.0+ae06d04256876064/node_modules/@capacitor/app"),
        .package(name: "CapacitorDevice", path: "../../../node_modules/.bun/@capacitor+device@7.0.2+ae06d04256876064/node_modules/@capacitor/device"),
        .package(name: "CapacitorDialog", path: "../../../node_modules/.bun/@capacitor+dialog@7.0.2+ae06d04256876064/node_modules/@capacitor/dialog"),
        .package(name: "CapacitorHaptics", path: "../../../node_modules/.bun/@capacitor+haptics@7.0.2+ae06d04256876064/node_modules/@capacitor/haptics"),
        .package(name: "CapacitorKeyboard", path: "../../../node_modules/.bun/@capacitor+keyboard@7.0.3+ae06d04256876064/node_modules/@capacitor/keyboard"),
        .package(name: "CapacitorNetwork", path: "../../../node_modules/.bun/@capacitor+network@7.0.2+ae06d04256876064/node_modules/@capacitor/network"),
        .package(name: "CapacitorStatusBar", path: "../../../node_modules/.bun/@capacitor+status-bar@7.0.3+ae06d04256876064/node_modules/@capacitor/status-bar"),
        .package(name: "SentryCapacitor", path: "../../../node_modules/.bun/@sentry+capacitor@3.2.1+7983534ab0d0714e/node_modules/@sentry/capacitor")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "CapacitorApp", package: "CapacitorApp"),
                .product(name: "CapacitorDevice", package: "CapacitorDevice"),
                .product(name: "CapacitorDialog", package: "CapacitorDialog"),
                .product(name: "CapacitorHaptics", package: "CapacitorHaptics"),
                .product(name: "CapacitorKeyboard", package: "CapacitorKeyboard"),
                .product(name: "CapacitorNetwork", package: "CapacitorNetwork"),
                .product(name: "CapacitorStatusBar", package: "CapacitorStatusBar"),
                .product(name: "SentryCapacitor", package: "SentryCapacitor")
            ]
        )
    ]
)
