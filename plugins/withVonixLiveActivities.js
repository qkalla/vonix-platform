const fs = require("node:fs");
const path = require("node:path");
const {
  withAndroidManifest,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} = require("@expo/config-plugins");

const extensionName = "VonixLiveActivityWidget";

function withLiveActivityInfoPlist(config) {
  return withInfoPlist(config, (mod) => {
    mod.modResults.NSSupportsLiveActivities = true;
    return mod;
  });
}

function withLiveActivityAndroidPermission(config) {
  return withAndroidManifest(config, (mod) => {
    const permissions = mod.modResults.manifest["uses-permission"] ?? [];
    if (
      !permissions.some(
        (permission) =>
          permission.$["android:name"] ===
          "android.permission.POST_NOTIFICATIONS",
      )
    ) {
      permissions.push({
        $: { "android:name": "android.permission.POST_NOTIFICATIONS" },
      });
    }
    mod.modResults.manifest["uses-permission"] = permissions;
    return mod;
  });
}

function withLiveActivityWidgetFiles(config) {
  return withDangerousMod(config, [
    "ios",
    async (mod) => {
      const moduleDirectory = path.join(
        mod.modRequest.projectRoot,
        "modules",
        "vonix-live-activities",
        "ios",
      );
      const projectDirectory = mod.modRequest.platformProjectRoot;
      for (const fileName of [
        "VonixLiveActivityAttributes.swift",
        `${extensionName}.swift`,
        `${extensionName}-Info.plist`,
      ]) {
        fs.copyFileSync(
          path.join(moduleDirectory, fileName),
          path.join(projectDirectory, fileName),
        );
      }
      return mod;
    },
  ]);
}

function withLiveActivityWidgetTarget(config) {
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const targets = project.pbxNativeTargetSection();
    const existingExtension = Object.values(targets).find(
      (target) => target?.name === `"${extensionName}"`,
    );
    if (existingExtension) {
      const appTarget = project.getFirstTarget();
      const appConfigurationList =
        project.hash.project.objects.XCConfigurationList[
          appTarget.firstTarget.buildConfigurationList
        ];
      const extensionConfigurationList =
        project.hash.project.objects.XCConfigurationList[
          existingExtension.buildConfigurationList
        ];
      for (const [index, reference] of
        extensionConfigurationList.buildConfigurations.entries()) {
        const extensionSettings =
          project.pbxXCBuildConfigurationSection()[reference.value]
            ?.buildSettings;
        const appReference = appConfigurationList.buildConfigurations[index];
        const appSettings = appReference
          ? project.pbxXCBuildConfigurationSection()[appReference.value]
              ?.buildSettings
          : undefined;
        if (extensionSettings) {
          extensionSettings.CURRENT_PROJECT_VERSION =
            appSettings?.CURRENT_PROJECT_VERSION ??
            config.ios?.buildNumber ??
            "1";
          extensionSettings.MARKETING_VERSION = config.version ?? "1.0.0";
        }
      }
      return mod;
    }

    const appTarget = project.getFirstTarget();
    const appConfigurationList =
      project.hash.project.objects.XCConfigurationList[
        appTarget.firstTarget.buildConfigurationList
      ];
    const appBundleId = appConfigurationList.buildConfigurations
      .map(
        (reference) =>
          project.pbxXCBuildConfigurationSection()[reference.value]
            ?.buildSettings?.PRODUCT_BUNDLE_IDENTIFIER,
      )
      .find((value) => typeof value === "string");
    const bundleId =
      typeof appBundleId === "string"
        ? appBundleId.replaceAll('"', "")
        : config.ios?.bundleIdentifier ?? "am.vonix.client";
    const extension = project.addTarget(
      extensionName,
      "app_extension",
      extensionName,
      `${bundleId}.liveactivity`,
    );

    project.addBuildPhase(
      [],
      "PBXSourcesBuildPhase",
      "Sources",
      extension.uuid,
    );
    project.addBuildPhase(
      [],
      "PBXFrameworksBuildPhase",
      "Frameworks",
      extension.uuid,
    );
    const productReference =
      project.pbxFileReferenceSection()[
        extension.pbxNativeTarget.productReference
      ];
    delete productReference.fileEncoding;
    delete productReference.lastKnownFileType;
    delete productReference.explicitFileType;

    for (const fileName of [
      "VonixLiveActivityAttributes.swift",
      `${extensionName}.swift`,
    ]) {
      const source = project.addFile(
        fileName,
        project.getFirstProject().firstProject.mainGroup,
        { target: extension.uuid, defaultEncoding: 4 },
      );
      if (!source) {
        throw new Error(`Could not add ${fileName} to the Live Activity widget target.`);
      }
      source.target = extension.uuid;
      source.uuid = project.generateUuid();
      delete project.pbxFileReferenceSection()[source.fileRef]
        .explicitFileType;
      project.addToPbxBuildFileSection(source);
      project.addToPbxSourcesBuildPhase(source);
    }

    const extensionTarget = targets[extension.uuid];
    const configurationList =
      project.hash.project.objects.XCConfigurationList[
        extensionTarget.buildConfigurationList
      ];
    for (const [index, reference] of
      configurationList.buildConfigurations.entries()) {
      const buildConfiguration =
        project.pbxXCBuildConfigurationSection()[reference.value];
      const settings = buildConfiguration.buildSettings;
      const appReference = appConfigurationList.buildConfigurations[index];
      const appSettings = appReference
        ? project.pbxXCBuildConfigurationSection()[appReference.value]
            ?.buildSettings
        : undefined;
      settings.APPLICATION_EXTENSION_API_ONLY = "YES";
      settings.GENERATE_INFOPLIST_FILE = "YES";
      settings.INFOPLIST_FILE = `${extensionName}-Info.plist`;
      settings.INFOPLIST_KEY_NSExtension_NSExtensionPointIdentifier =
        "com.apple.widgetkit-extension";
      settings.IPHONEOS_DEPLOYMENT_TARGET = "16.4";
      settings.SWIFT_VERSION = "5.0";
      settings.TARGETED_DEVICE_FAMILY = '"1,2"';
      settings.SKIP_INSTALL = "YES";
      settings.CURRENT_PROJECT_VERSION =
        appSettings?.CURRENT_PROJECT_VERSION ??
        config.ios?.buildNumber ??
        "1";
      settings.MARKETING_VERSION = config.version ?? "1.0.0";
      if (settings.CODE_SIGN_STYLE === undefined) {
        settings.CODE_SIGN_STYLE = "Automatic";
      }
    }
    for (const reference of appConfigurationList.buildConfigurations) {
      const team =
        project.pbxXCBuildConfigurationSection()[reference.value]?.buildSettings
          ?.DEVELOPMENT_TEAM;
      if (typeof team === "string" && team.length) {
        for (const extensionConfiguration of configurationList.buildConfigurations) {
          project.pbxXCBuildConfigurationSection()[
            extensionConfiguration.value
          ].buildSettings.DEVELOPMENT_TEAM = team;
        }
        break;
      }
    }
    return mod;
  });
}

module.exports = function withVonixLiveActivities(config) {
  config = withLiveActivityInfoPlist(config);
  config = withLiveActivityAndroidPermission(config);
  config = withLiveActivityWidgetFiles(config);
  return withLiveActivityWidgetTarget(config);
};
