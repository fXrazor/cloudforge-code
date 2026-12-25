# Protected packages

A protected package is your whole project in one encrypted file, such as `Shop.cfpackage`. It opens only with its password, so you can send it by mail, chat or USB stick.

## Save a package

1. Open the project and choose **File > Save Project as Protected Package**. It is also in the menu of the Projects view.
2. Choose what else goes in: saved secrets, variable values and key files, and Terraform state. You see only the ones your project has.
3. Let CloudForge make a password, or type one of at least 12 characters.
4. Choose where to save the file.

Send the password another way than the file, for example by phone. CloudForge does not keep it. Without it, nobody can open the file.

## Open a package

1. Choose **File > Open Protected Package**, or double-click the file.
2. Choose where the project goes. It gets a new folder and never replaces a project you have.
3. Type the password.
4. Sign in to your own cloud account in Cloud Accounts.

Open packages only from people you know.

## What is inside

| Always | You choose | Never |
| --- | --- | --- |
| Terraform files, diagrams, documents and other project files | Saved secrets, such as database passwords | Cloud account keys and sign-ins |
| | `.tfvars` and `.env` files, private keys and certificates | Git history and Restore Center history |
| | Terraform state | Downloaded providers, plan files and deleted architectures |

Repositories outside the project folder are not inside. CloudForge names them when you save.

If you use environments, include the variable values. Each environment is a `.tfvars` file.

If you include the state, let only one person deploy after that. The two copies do not know about each other. Without the state, Terraform on the other computer would create everything again.

## Where secrets are kept

| What | On your computer | In Git with Share Project |
| --- | --- | --- |
| Saved secrets, such as database passwords | Encrypted by Windows for your user, outside the project | No |
| Azure and AWS keys | Windows Credential Manager | No |
| Google key | Encrypted by Windows for your user | No |
| Variable values in `.tfvars` | Plain text in the project | No |
| Terraform state, which can hold passwords | Plain text in the project | No |
| Values typed into `.tf` files | Plain text in the project | **Yes** |

Windows ties saved secrets to your user on your computer, so copying the project folder does not take them along. A protected package does.

Share Project adds the rules that keep these files out of Git. If you use your own Git commands before that, add `*.tfvars` and `*.tfstate*` to `.gitignore` first.

## Without CloudForge

The package is a standard [age](https://age-encryption.org) file. This opens it: `age -d Shop.cfpackage | tar xz`.
