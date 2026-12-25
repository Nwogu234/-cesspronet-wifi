# Cesspro weekly backup (DRAFT for Muse; Lospino D first, after the tunnel works and Clemence's yes).
# RouterOS 7.25. Adds ONE script, cesspro-backup. It edits nothing else and adds no schedule: the tunnel worker on
# the Oracle server runs it once a week (and on request from the panel) through the REST API.
# What the script does: an encrypted /system backup (aes-sha256, with this router's own backup password), sends it over
# SFTP inside the tunnel to this router's own drop box on the server, then deletes the file from the router.
# The server encrypts it again (age) and keeps the last 8; the website only ever sees name, size and checksum.
#
# Before running:
#   - backup-setup.sh has been run on the server for this lodge; it printed the drop-box password (bk- user).
#   - Make a NEW random backup password for this router (24+ characters). Keep it offline with Clemence or Paschal,
#     next to the age private key. It never goes on the Oracle server, in chat or in Slack.
#   - Check first, read only: /tool fetch on this RouterOS can reach SFTP with sha2 MACs. If it can't, the server
#     side needs --sha1 (see backup-setup.sh). Tell Gilfoyle which.
# dont-require-permissions=yes lets the narrow REST user (read, write, api, rest-api) start it without getting the
# "sensitive" right itself. That means anyone with read access to this router can read the two passwords in it:
# accepted, because the drop-box password can only write into this router's own empty drop box.
#
# Fill in the four values, then paste everything from "{" to the closing "}" as ONE piece, in Safe Mode.
{
:local slug "lospino-d"
:local dropUser "bk-lospino-d"
:local dropPass "DROP_BOX_PASSWORD"
:local backupPass "ROUTER_BACKUP_PASSWORD"
:if ($dropPass = "DROP_BOX_PASSWORD" || $backupPass = "ROUTER_BACKUP_PASSWORD") do={ :error "fill in the two passwords first" }
:if ([:len $backupPass] < 24) do={ :error "the backup password must be at least 24 characters" }
:if ([:len [/system script find name="cesspro-backup"]] > 0) do={ :error "cesspro-backup already exists: remove it first if you mean to replace it" }
/system script add name=cesspro-backup dont-require-permissions=yes policy=read,write,policy,test,sensitive,ftp source=(":local slug \"$slug\"; :local dropUser \"$dropUser\"; :local dropPass \"$dropPass\"; :local backupPass \"$backupPass\";" . {
  # File name: cp-<lodge>-YYYY-MM-DD-HHMM (the server refuses any other name)
  :local d [/system clock get date]; :local t [/system clock get time]
  :local n ("cp-" . $slug . "-" . $d . "-" . [:pick $t 0 2] . [:pick $t 3 5])
  /system backup save name=$n password=$backupPass encryption=aes-sha256
  :delay 3s
  :local f [/file find name=($n . ".backup")]
  :if ([:len $f] = 0) do={ :error "backup file was not made" }
  :do {
    /tool fetch upload=yes mode=sftp address=10.77.0.1 port=22 user=$dropUser password=$dropPass \
      src-path=($n . ".backup") dst-path=("/incoming/" . $n . ".backup")
  } on-error={ /file remove $f; :error "upload to the server failed" }
  /file remove $f
})
:put "cesspro-backup added. Test it once from the panel (Backup now) and check the Router panel shows the new backup."
}
