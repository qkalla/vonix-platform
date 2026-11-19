Pod::Spec.new do |s|
  s.name           = 'VonixLiveActivities'
  s.version        = '1.0.0'
  s.summary        = 'Vonix native Live Activity controls.'
  s.description    = 'Expo module for iOS ActivityKit and Android ongoing notifications.'
  s.license        = { :type => 'Proprietary' }
  s.author         = 'Vonix'
  s.homepage       = 'https://vonix.am'
  s.platforms      = { :ios => '16.2' }
  s.source         = { :git => 'https://github.com/expo/expo.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = [
    'VonixLiveActivityAttributes.swift',
    'VonixLiveActivitiesModule.swift',
  ]
end
