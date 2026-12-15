import AsyncStorage from '@react-native-async-storage/async-storage'
import { StatusBar } from 'expo-status-bar'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, PermissionsAndroid, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { WebView as WebViewOriginal } from 'react-native-webview'

// Os tipos desta versão da WebView se anulam (as props de iOS, Android e Windows se cruzam em `never`).
// O componente funciona; aqui ele só ganha um tipo aberto.
type Controle = { goBack: () => void; reload: () => void }
const WebView = WebViewOriginal as unknown as React.ComponentType<Record<string, unknown> & { ref?: React.Ref<Controle> }>
type Evento = { nativeEvent: { description?: string; statusCode: number; canGoBack: boolean } }

const CHAVE = 'servidor'
const PADRAO = 'https://soma-prato-soma-prato.gkgtsp.easypanel.host'
const REDE_LOCAL = /^http:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|localhost)/i
const VERDE = '#073F3A'
const CREME = '#FAF7EE'

const CAPTURA = `(function(){var m=function(t){try{window.ReactNativeWebView.postMessage(t)}catch(e){}};
window.addEventListener('error',function(e){m('Erro: '+e.message+(e.filename?' ('+e.filename.split('/').pop()+':'+e.lineno+')':''))});
window.addEventListener('unhandledrejection',function(e){m('Erro: '+(e.reason&&e.reason.message?e.reason.message:e.reason))});
})();true;`

const normalizar = (s: string): string => {
  const t = s.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(t) ? t : `http://${t}`
}

export default function App() {
  const [servidor, setServidor] = useState<string | null>(null)
  const [editando, setEditando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [carregado, setCarregado] = useState(false)

  useEffect(() => {
    // O WebView só consegue usar o microfone se o app já tiver a permissão do Android.
    if (Platform.OS === 'android') void PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA])
    void AsyncStorage.getItem(CHAVE).then((s) => {
      // Quem instalou a versão antiga tem um endereço de rede local guardado: passa a usar o servidor na internet.
      const guardado = s && !REDE_LOCAL.test(s) ? s : PADRAO
      setServidor(guardado)
      if (guardado !== s) void AsyncStorage.setItem(CHAVE, guardado)
      setEditando(false)
      setCarregado(true)
    })
  }, [])

  if (!carregado) return <View style={[estilos.tela, estilos.centro]}><ActivityIndicator color={VERDE} /></View>

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={estilos.tela} edges={['top', 'bottom']}>
        {editando || erro ? (
          <Conectar
            inicial={servidor ?? PADRAO}
            erro={erro}
            conectar={(s) => {
              void AsyncStorage.setItem(CHAVE, s)
              setServidor(s)
              setErro(null)
              setEditando(false)
            }}
          />
        ) : (
          <Sistema url={servidor!} falhou={(m) => setErro(m)} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

function Sistema({ url, falhou }: { url: string; falhou: (m: string) => void }) {
  const ref = useRef<Controle>(null)
  const voltar = useRef(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [rodada, setRodada] = useState(0)
  useEffect(() => {
    const s = BackHandler.addEventListener('hardwareBackPress', () => {
      if (voltar.current) { ref.current?.goBack(); return true }
      return false
    })
    return () => s.remove()
  }, [])
  return (
    <View style={estilos.tela}>
    <WebView
      key={rodada}
      ref={ref}
      source={{ uri: url }}
      // Erros de JavaScript da página aparecem numa faixa, em vez de a tela ficar em branco sem explicação.
      injectedJavaScriptBeforeContentLoaded={CAPTURA}
      onMessage={(e: { nativeEvent: { data: string } }) => setAviso(e.nativeEvent.data.slice(0, 400))}
      style={estilos.tela}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      thirdPartyCookiesEnabled
      allowFileAccess
      mixedContentMode="always"
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      startInLoadingState
      renderLoading={() => <View style={[StyleSheet.absoluteFill, estilos.centro, estilos.tela]}><ActivityIndicator size="large" color={VERDE} /></View>}
      onNavigationStateChange={(n: { canGoBack: boolean }) => { voltar.current = n.canGoBack }}
      onError={(e: Evento) => falhou(`Não consegui abrir ${url}. ${e.nativeEvent.description}`)}
      onHttpError={(e: Evento) => { if (e.nativeEvent.statusCode >= 500) falhou(`O servidor respondeu com erro ${e.nativeEvent.statusCode}.`) }}
      onRenderProcessGone={() => { setAviso('A tela travou (pouca memória?) e foi recarregada.'); setRodada((r) => r + 1) }}
      onContentProcessDidTerminate={() => { setAviso('A tela travou e foi recarregada.'); setRodada((r) => r + 1) }}
    />
    {aviso && (
      <Pressable style={estilos.faixa} onPress={() => setAviso(null)}>
        <Text style={estilos.faixaTexto}>{aviso}</Text>
        <Text style={estilos.faixaFechar}>Toque para fechar</Text>
      </Pressable>
    )}
    </View>
  )
}

function Conectar({ inicial, erro, conectar }: { inicial: string; erro: string | null; conectar: (s: string) => void }) {
  const [valor, setValor] = useState(inicial)
  return (
    <KeyboardAvoidingView style={[estilos.tela, estilos.conectar]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={estilos.marca}>SomaPrato</Text>
      <Text style={estilos.texto}>Endereço do servidor do SomaPrato. O padrão é o servidor na internet; só mude se a sua empresa usar outro endereço.</Text>
      {erro && <Text style={estilos.erro}>{erro}</Text>}
      <TextInput
        style={estilos.campo}
        value={valor}
        onChangeText={setValor}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="https://seu-dominio"
        onSubmitEditing={() => conectar(normalizar(valor))}
      />
      <Pressable style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.85 }]} onPress={() => conectar(normalizar(valor))}>
        <Text style={estilos.botaoTexto}>{erro ? 'Tentar de novo' : 'Conectar'}</Text>
      </Pressable>
    </KeyboardAvoidingView>
  )
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: CREME },
  faixa: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#8A1C1C', padding: 12 },
  faixaTexto: { color: '#fff', fontSize: 13 },
  faixaFechar: { color: '#ffd9d9', fontSize: 11, marginTop: 4 },
  centro: { alignItems: 'center', justifyContent: 'center' },
  conectar: { padding: 24, justifyContent: 'center', gap: 16 },
  marca: { fontSize: 32, fontWeight: '800', color: VERDE },
  texto: { fontSize: 16, lineHeight: 23, color: '#10241F' },
  erro: { fontSize: 15, lineHeight: 21, color: '#B5471A', backgroundColor: '#FDEEE6', padding: 12, borderRadius: 12 },
  campo: { borderWidth: 1, borderColor: '#CBC5B3', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, backgroundColor: '#fff', color: '#10241F' },
  botao: { backgroundColor: VERDE, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  botaoTexto: { color: '#fff', fontSize: 17, fontWeight: '700' },
})
