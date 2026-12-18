import { session } from 'electron'

/**
 * The app needs no device permissions: camera, microphone, geolocation and friends are denied
 * before the renderer can ask, so a compromised renderer cannot prompt the user.
 */
export function denyPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false)
  })

  session.defaultSession.setPermissionCheckHandler(() => false)
}
