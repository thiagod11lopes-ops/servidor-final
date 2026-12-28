using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class Program
{
    private const string RecursoPacote = "AcompOPMS.Atualizacao.pacote.zip";

    [STAThread]
    private static int Main(string[] args)
    {
        bool quiet = false;
        bool verificar = false;
        bool semReinicioDashboard = false;
        string raizArg = "";
        foreach (string arg in args)
        {
            if (string.Equals(arg, "/quiet", StringComparison.OrdinalIgnoreCase)) quiet = true;
            if (string.Equals(arg, "/verificar", StringComparison.OrdinalIgnoreCase)) verificar = true;
            if (string.Equals(arg, "/sem-reinicio-dashboard", StringComparison.OrdinalIgnoreCase)) semReinicioDashboard = true;
            if (arg.StartsWith("/raiz=", StringComparison.OrdinalIgnoreCase))
                raizArg = arg.Substring(6).Trim().Trim('"');
        }

        string temp = Path.Combine(Path.GetTempPath(), "AcompOPMS-atualizacao-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(temp);
            ExtrairPacote(temp);

            string manifestoPath = Path.Combine(temp, "manifesto.json");
            if (!File.Exists(manifestoPath))
                throw new InvalidOperationException("O executavel nao contem o manifesto da atualizacao.");

            string json = File.ReadAllText(manifestoPath, Encoding.UTF8);
            string numero = LerNumero(json);
            if (string.IsNullOrEmpty(numero) || numero == "0")
                throw new InvalidOperationException("O executavel nao traz o numero da atualizacao.");

            int alterados = ContarLista(json, "alterados");
            int removidos = ContarLista(json, "removidos");
            Console.WriteLine("Atualizacao " + numero);
            Console.WriteLine("Alterados: " + alterados);
            Console.WriteLine("Removidos: " + removidos);

            if (verificar)
                return 0;

            string raiz = EncontrarRaiz(raizArg);
            if (string.IsNullOrEmpty(raiz))
                throw new InvalidOperationException("Nao encontrei a pasta Servidor-final neste computador.");

            if (!quiet)
            {
                string pergunta =
                    "Instalar a atualizacao " + numero + " neste servidor?" + Environment.NewLine +
                    Environment.NewLine +
                    raiz + Environment.NewLine +
                    Environment.NewLine +
                    "Arquivos alterados ou novos: " + alterados + Environment.NewLine +
                    "Arquivos removidos: " + removidos + Environment.NewLine +
                    Environment.NewLine +
                    "Banco, certificados, config.env e cadastros serao preservados.";
                DialogResult resposta = MessageBox.Show(
                    pergunta,
                    "Atualizacao " + numero,
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                if (resposta != DialogResult.Yes)
                    return 3;
            }

            string instalador = Path.Combine(temp, "instalador", "Instalar-Atualizacao.ps1");
            if (!File.Exists(instalador))
                throw new InvalidOperationException("O executavel nao contem o instalador da atualizacao.");

            string exePath = Assembly.GetExecutingAssembly().Location;
            int codigo = RodarInstalador(instalador, temp, raiz, exePath, quiet, semReinicioDashboard);
            if (codigo != 0)
                throw new InvalidOperationException("A instalacao da atualizacao " + numero + " nao foi concluida.");

            string ok = "Atualizacao " + numero + " instalada.";
            Console.WriteLine(ok);
            if (!quiet)
            {
                MessageBox.Show(ok, "Atualizacao " + numero, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            if (!quiet)
            {
                MessageBox.Show(ex.Message, "Atualizacao", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            return 1;
        }
        finally
        {
            try
            {
                if (Directory.Exists(temp)) Directory.Delete(temp, true);
            }
            catch
            {
            }
        }
    }

    private static int RodarInstalador(string instalador, string pacote, string raiz, string arquivo, bool quiet, bool semReinicioDashboard)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = "powershell.exe";
        info.Arguments =
            "-NoProfile -ExecutionPolicy Bypass -File \"" + instalador + "\"" +
            " -Pacote \"" + pacote + "\"" +
            " -Raiz \"" + raiz + "\"" +
            " -Arquivo \"" + arquivo + "\"" +
            (quiet ? " -Quiet" : "") +
            (semReinicioDashboard ? " -SemReinicioDashboard" : "");
        info.UseShellExecute = false;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.CreateNoWindow = true;
        info.StandardOutputEncoding = Encoding.UTF8;
        info.StandardErrorEncoding = Encoding.UTF8;

        using (Process proc = new Process())
        {
            proc.StartInfo = info;
            StringBuilder saida = new StringBuilder();
            StringBuilder erro = new StringBuilder();
            proc.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) saida.AppendLine(e.Data);
            };
            proc.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) erro.AppendLine(e.Data);
            };
            proc.Start();
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
            proc.WaitForExit();
            string textoSaida = saida.ToString().Trim();
            string textoErro = erro.ToString().Trim();
            if (textoSaida.Length > 0) Console.WriteLine(textoSaida);
            if (textoErro.Length > 0) Console.Error.WriteLine(textoErro);
            if (proc.ExitCode != 0 && textoErro.Length > 0)
                throw new InvalidOperationException(textoErro);
            if (proc.ExitCode != 0 && textoSaida.Length > 0)
                throw new InvalidOperationException(textoSaida);
            return proc.ExitCode;
        }
    }

    private static string EncontrarRaiz(string raizArg)
    {
        if (!string.IsNullOrEmpty(raizArg) && EhRaizServidor(raizArg))
            return Path.GetFullPath(raizArg);

        string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        while (!string.IsNullOrEmpty(dir))
        {
            if (EhRaizServidor(dir)) return dir;
            DirectoryInfo pai = Directory.GetParent(dir);
            if (pai == null) break;
            dir = pai.FullName;
        }

        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string candidato = Path.Combine(desktop, "Servidor-final");
        if (EhRaizServidor(candidato)) return candidato;
        return "";
    }

    private static bool EhRaizServidor(string dir)
    {
        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
        if (File.Exists(Path.Combine(dir, "Instalar-Servidor-AcompOPMS.exe"))) return true;
        string portatil = Path.Combine(dir, "Geral", "Arquivo", "Arquivos", "Servidor", "Gereal", "AcompSolemp", "servidor-portatil");
        return Directory.Exists(portatil);
    }

    private static void ExtrairPacote(string destino)
    {
        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream recurso = asm.GetManifestResourceStream(RecursoPacote))
        {
            if (recurso == null)
                throw new InvalidOperationException("O executavel nao contem o pacote da atualizacao.");

            string zipPath = Path.Combine(destino, "pacote.zip");
            using (FileStream arquivo = File.Create(zipPath))
            {
                recurso.CopyTo(arquivo);
            }

            string raiz = Path.GetFullPath(destino).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            using (ZipArchive zip = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry entrada in zip.Entries)
                {
                    string nome = entrada.FullName.Replace('/', Path.DirectorySeparatorChar);
                    if (string.IsNullOrEmpty(nome) || nome.EndsWith(Path.DirectorySeparatorChar.ToString()))
                        continue;

                    string saida = Path.GetFullPath(Path.Combine(destino, nome));
                    if (!saida.StartsWith(raiz, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("O pacote contem um caminho invalido.");

                    string pasta = Path.GetDirectoryName(saida);
                    if (!string.IsNullOrEmpty(pasta)) Directory.CreateDirectory(pasta);
                    entrada.ExtractToFile(saida, true);
                }
            }
        }
    }

    private static string LerNumero(string json)
    {
        Match m = Regex.Match(json, "\"numero\"\\s*:\\s*\"?(\\d+(?:\\.\\d+)?)\"?");
        if (!m.Success) return "";
        return m.Groups[1].Value;
    }

    private static int ContarLista(string json, string chave)
    {
        Match bloco = Regex.Match(json, "\"" + chave + "\"\\s*:\\s*\\[(.*?)\\]", RegexOptions.Singleline);
        if (!bloco.Success) return 0;
        string corpo = bloco.Groups[1].Value.Trim();
        if (corpo.Length == 0) return 0;
        return Regex.Matches(corpo, "\"([^\"\\\\]|\\\\.)*\"").Count;
    }
}
