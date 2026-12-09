import { Client } from "discord-rpc";
import { Plugin, PluginManifest, TFile } from "obsidian";
import { Logger } from "./logger";
import { DiscordRPCSettings, PluginState } from "./settings/settings";
import { DiscordRPCSettingsTab } from "./settings/settings-tab";
import { StatusBar } from "./status-bar";

export default class ObsidianDiscordRPC extends Plugin {
  public state: PluginState;
  public settings: DiscordRPCSettings;
  public statusBar: StatusBar;
  public rpc: Client;
  public logger: Logger = new Logger();
  public currentFile: TFile | null = null;
  public loadedTime: Date;
  public lastSetTime: Date;

  setState(state: PluginState) {
    this.state = state;
  }

  getState(): PluginState {
    return this.state;
  }

  public getApp(): any {
    return this.app;
  }

  public getPluginManifest(): PluginManifest {
    return this.manifest;
  }

  async onload() {
    let statusBarEl = this.addStatusBarItem();
    this.statusBar = new StatusBar(statusBarEl);

    // Merge with defaults so settings added in newer versions get a value
    this.settings = Object.assign(
      new DiscordRPCSettings(),
      await this.loadData()
    );

    this.registerEvent(
      this.app.workspace.on("file-open", this.onFileOpen, this)
    );

    this.registerInterval(window.setInterval(async () => {
      if (this.settings.showConnectionTimer && this.getState() == PluginState.connected){
        this.statusBar.displayTimer(this.settings.useLoadedTime ? this.loadedTime : this.lastSetTime);
      }
    }, 500));

    this.registerDomEvent(statusBarEl, "click", async () => {
      if (this.getState() == PluginState.disconnected) {
        await this.connectDiscord();
      } else if (this.getState() == PluginState.connected) {
        await this.disconnectDiscord();
      }
    });

    this.addSettingTab(new DiscordRPCSettingsTab(this.app, this));

    this.addCommand({
      id: "reconnect-discord",
      name: "Reconnect to Discord",
      callback: async () => await this.connectDiscord(),
    });

    this.addCommand({
      id: "disconnect-discord",
      name: "Disconnect from Discord",
      callback: async () => await this.disconnectDiscord(),
    });

    if (this.settings.connectOnStart) {
      // Wait for the workspace so the active file is known, and don't block
      // Obsidian's startup while the Discord login is pending.
      this.app.workspace.onLayoutReady(async () => {
        this.currentFile = this.app.workspace.getActiveFile();
        await this.connectDiscord();
      });
    } else {
      this.setState(PluginState.disconnected);
      this.statusBar.displayState(
        this.getState(),
        this.settings.autoHideStatusBar
      );
    }
  }

  async onFileOpen(file: TFile | null) {
    // file is null when the last tab is closed: keep showing the last file
    if (file) {
      this.currentFile = file;
    }
    await this.refreshActivity();
  }

  /** Re-send the activity for the current file (or a placeholder if none). */
  async refreshActivity(): Promise<void> {
    if (this.getState() !== PluginState.connected) return;
    try {
      await this.setActivity(
        this.app.vault.getName(),
        this.currentFile ? this.currentFile.basename : "...",
        this.currentFile ? this.currentFile.extension : ""
      );
    } catch (error) {
      console.error("discordrpc: failed to set activity", error);
    }
  }

  async onunload() {
    await this.saveData(this.settings);
    await this.destroyClient();
  }

  private async destroyClient(): Promise<void> {
    const rpc = this.rpc;
    this.rpc = undefined;
    if (!rpc) return;
    try {
      await rpc.clearActivity();
    } catch (error) {
      // not connected; nothing to clear
    }
    try {
      await rpc.destroy();
    } catch (error) {
      // already closed
    }
  }

  async connectDiscord(): Promise<void> {
    this.loadedTime = new Date();
    this.lastSetTime = new Date();

    // Close a previous client so reconnecting doesn't leak connections
    await this.destroyClient();

    this.rpc = new Client({
      transport: "ipc",
    });

    this.setState(PluginState.connecting);
    this.statusBar.displayState(
      this.getState(),
      this.settings.autoHideStatusBar
    );

    this.rpc.once("ready", () => {
      this.setState(PluginState.connected);
      this.statusBar.displayState(
        this.getState(),
        this.settings.autoHideStatusBar
      );
      this.logger.log("Connected to Discord", this.settings.showPopups);
    });

    try {
      await this.rpc.login({
        clientId: "763813185022197831",
      });
      await this.refreshActivity();
    } catch (error) {
      console.error("discordrpc: login failed", error);
      await this.destroyClient();
      this.setState(PluginState.disconnected);
      this.statusBar.displayState(
        this.getState(),
        this.settings.autoHideStatusBar
      );
      this.logger.log("Failed to connect to Discord", this.settings.showPopups);
    }
  }

  async disconnectDiscord(): Promise<void> {
    await this.destroyClient();
    this.setState(PluginState.disconnected);
    this.statusBar.displayState(
      this.getState(),
      this.settings.autoHideStatusBar
    );
    this.logger.log("Disconnected from Discord", this.settings.showPopups);
  }

  async setActivity(
    vaultName: string,
    fileName: string,
    fileExtension: string
  ): Promise<void> {
    if (this.getState() === PluginState.connected) {
      let vault: string;
      if (this.settings.customVaultName === "") {
        vault = vaultName;
      } else {
        vault = this.settings.customVaultName;
      }

      let file: string;
      if (this.settings.showFileExtension) {
        file = fileName + "." + fileExtension;
      } else {
        file = fileName;
      }

      let date: Date;
      if (this.settings.useLoadedTime) {
        date = this.loadedTime;
      } else {
        date = new Date();
      }
      this.lastSetTime = date;

      if (this.settings.privacyMode) {
        await this.rpc.setActivity({
          details: `Editing Notes`,
          state: `Working in a Vault`,
          startTimestamp: date,
          largeImageKey: "logo",
          largeImageText: "Obsidian",
        });
      } else if (
        this.settings.showVaultName &&
        this.settings.showCurrentFileName
      ) {
        await this.rpc.setActivity({
          details: `Editing ${file}`,
          state: `Vault: ${vault}`,
          startTimestamp: date,
          largeImageKey: "logo",
          largeImageText: "Obsidian",
        });
      } else if (this.settings.showVaultName) {
        await this.rpc.setActivity({
          state: `Vault: ${vault}`,
          startTimestamp: date,
          largeImageKey: "logo",
          largeImageText: "Obsidian",
        });
      } else if (this.settings.showCurrentFileName) {
        await this.rpc.setActivity({
          details: `Editing ${file}`,
          startTimestamp: date,
          largeImageKey: "logo",
          largeImageText: "Obsidian",
        });
      } else {
        await this.rpc.setActivity({
          startTimestamp: date,
          largeImageKey: "logo",
          largeImageText: "Obsidian",
        });
      }
    }
  }
}
