# SSH keys and passwords

CloudForge can make SSH keys and passwords for you. The secret part stays on your computer. It is never in your Terraform files, and AI agents never see it.

## Generate an SSH key

1. Select a machine and open the **Public key** field, for example under **admin ssh key** on an Azure Linux machine.
2. Choose **Generate SSH key**. The public key is filled in. The private key stays in CloudForge.
3. To sign in to the machine, choose **Save private key…**. You can protect the file with a passphrase. It goes to the `.ssh` folder of your Windows profile, and **Copy ssh Command** gives you the command.

| Cloud | Where the button is |
| --- | --- |
| Azure | Linux machines and scale sets, SSH public key, Kubernetes, storage local users |
| AWS | Key pair, Lightsail key pair, Transfer SSH key. Give the EC2 instance the key pair in **Key name**. |
| Google Cloud | **Metadata** of a machine, a template or the project (**Add SSH key**, with the login name), and OS Login |

CloudForge makes Ed25519 keys, and RSA 4096 where a cloud asks for RSA. For a Windows machine on EC2, make an RSA key in Cloud Accounts.

## Generate a password

1. On a password field, choose **Generate password**. CloudForge creates a sensitive variable for it.
2. Save the change if it is not saved by itself. The password is made as soon as the variable is in the `.tf` file.
3. **Copy password** puts it on the clipboard, outside the clipboard history.

Every environment has its own password. In **Variables**, the same buttons are beside **Set secret**, with a longer password of 32 characters.

## Use your own password

Type it in the password field. It is not saved until you choose how to keep it:

| Choice | What happens |
| --- | --- |
| **Store it sealed** | CloudForge creates a sensitive variable and keeps your password in Windows Credential Manager. The `.tf` file has only the name of the variable. This is the safe choice. |
| **Write it in the file** | Your password goes into the `.tf` file as you typed it. Anyone who can open the file or its Git history can read it. |

A field with a password in the file says **Set in the file, hidden here**. Type a new one to replace it, or choose **Use sensitive variable** to move away from it. Sharing or exporting a project as plain files is refused while a password is in a file.

## See all keys and secrets

Open **Cloud Accounts** and look at **Project Secrets**. You can copy a public key, save a private key, copy or replace a secret, and delete one. A deleted key cannot be brought back.

## Use a script instead

**Add script to project** in Cloud Accounts puts `cloudforge-secrets.ps1` and `cloudforge-secrets.sh` in the `scripts` folder of your project. You or an AI agent can run them in a terminal:

```
powershell -ExecutionPolicy Bypass -File scripts\cloudforge-secrets.ps1 key web_vm
powershell -ExecutionPolicy Bypass -File scripts\cloudforge-secrets.ps1 password 32
```

The script prints the public key only. The private key goes to your `.ssh` folder and the public key to `ssh-public-keys` in the project. A password goes to the clipboard.

An agent that may open any file on your computer could still open the private key. Add `-Passphrase` to protect it, or use the buttons, which leave no file.

## Good to know

- Terraform stores many password values in its state, also when they come from a variable. Keep the state private. Arguments that end in `_wo` are not stored there.
- Keys and secrets belong to your Windows user. A copied project folder does not have them. A protected package does, if you include saved secrets.
