import SwiftUI

@main
struct DataBreachApp: App {
    @State private var game = GameController()

    var body: some Scene {
        Window("Data Breach", id: "main") {
            GameView(controller: game)
                .frame(minWidth: 1024, minHeight: 640)
                .background(Color.black)
                .preferredColorScheme(.dark)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            CommandGroup(replacing: .newItem) {}
            CommandMenu("Spiel") {
                Button("Neu laden") { game.reload() }
                    .keyboardShortcut("r", modifiers: .command)
            }
        }
    }
}
