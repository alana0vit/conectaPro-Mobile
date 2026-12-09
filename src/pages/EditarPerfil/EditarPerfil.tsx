import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  FlatList,
  ActivityIndicator,
  Platform,
  Image,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useForm, Controller } from 'react-hook-form';
import { useNavigation } from '@react-navigation/native';
import Toast from 'react-native-toast-message';
import MaskInput from 'react-native-mask-input';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosError } from 'axios';
import api from '../../services/api';
import { getUserId } from '../../services/auth';

type RawDateTimePickerProps = React.ComponentProps<typeof DateTimePicker>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type CleanDateTimePickerProps = DistributiveOmit<RawDateTimePickerProps, 'onChange'> & {
  onChange?: (event: DateTimePickerEvent, date?: Date) => void;
};

const CleanDateTimePicker: React.FC<CleanDateTimePickerProps> = (props) => (
  <DateTimePicker {...(props as RawDateTimePickerProps)} />
);

interface EditarPerfilForm {
  name: string;
  email: string;
  phone: string;
  birthDate: string;
  categoryId?: string;
  zipCode: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  password: string;
}

interface CategoriaItem {
  id: number;
  name: string;
}

interface AddressData {
  zipCode?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

interface UserProfileData {
  id: number;
  name: string;
  email: string;
  phone?: string;
  birthDate?: string;
  userType: string;
  registryId: string;
  photo?: string | null;
  categories?: CategoriaItem[];
  addresses?: AddressData[];
  adresses?: AddressData[];
}

interface StoredUser {
  id: number | string;
  name?: string;
  [key: string]: unknown;
}

const TELEFONE_MASK = [
  '(', /\d/, /\d/, ')', ' ',
  /\d/, /\d/, /\d/, /\d/, /\d/,
  '-',
  /\d/, /\d/, /\d/, /\d/,
];

const CEP_MASK = [/\d/, /\d/, /\d/, /\d/, /\d/, '-', /\d/, /\d/, /\d/];

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
};

const parseBirthDate = (str: string): Date => {
  if (!str) return new Date();
  const parts = str.split('/');
  if (parts.length !== 3) return new Date();
  const parsed = new Date(
    Number(parts[2]),
    Number(parts[1]) - 1,
    Number(parts[0])
  );
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

const EditarPerfil: React.FC = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const {
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<EditarPerfilForm>({
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      birthDate: '',
      categoryId: '',
      zipCode: '',
      street: '',
      number: '',
      neighborhood: '',
      city: '',
      state: '',
      password: '',
    },
  });

  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [categoriasBanco, setCategoriasBanco] = useState<CategoriaItem[]>([]);
  const [userType, setUserType] = useState<string | null>(null);
  const [registryId, setRegistryId] = useState<string>('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [uploadingFoto, setUploadingFoto] = useState(false);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [usuarioAtual, setUsuarioAtual] = useState<UserProfileData | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const buscarEnderecoPorCep = async (cep: string) => {
    const cepLimpo = cep.replace(/\D/g, '');
    if (cepLimpo.length !== 8) return;
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const dados = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (dados.erro) {
        Toast.show({ type: 'error', text1: 'CEP não encontrado.' });
        return;
      }
      setValue('street', dados.logradouro || '');
      setValue('neighborhood', dados.bairro || '');
      setValue('city', dados.localidade || '');
      setValue('state', dados.uf || '');
    } catch {
      Toast.show({ type: 'error', text1: 'Erro ao buscar CEP.' });
    }
  };

  const carregarDados = useCallback(
    async (signal: AbortSignal) => {
      try {
        let userId: number | undefined;

        const storedUser = await AsyncStorage.getItem('@ConectaPro:user');
        if (storedUser && storedUser !== 'undefined') {
          const parsed = JSON.parse(storedUser) as StoredUser;
          userId = Number(parsed.id);
        }

        if (!userId) {
          const uid = await getUserId();
          userId = uid ? Number(uid) : undefined;
        }

        if (!userId) {
          if (!signal.aborted) {
            Toast.show({ type: 'error', text1: 'Usuário não autenticado' });
            navigation.goBack();
          }
          return;
        }

        const resUser = await api.get<UserProfileData>(`/api/user/${userId}`, { signal });
        if (signal.aborted) return;

        const userData = resUser.data;
        setUsuarioAtual(userData);
        setUserType(userData.userType);
        setRegistryId(userData.registryId);

        const photo = userData.photo || null;
        setPhotoName(photo);

        if (photo) {
          try {
            const imageResponse = await api.get<ArrayBuffer>(`/api/images/${photo}`, {
              responseType: 'arraybuffer',
              signal,
            });
            if (!signal.aborted) {
              const base64 = arrayBufferToBase64(imageResponse.data);
              const mimeType =
                (imageResponse.headers['content-type'] as string | undefined) || 'image/jpeg';
              setFotoPreview(`data:${mimeType};base64,${base64}`);
            }
          } catch (imageError) {
            if (!axios.isCancel(imageError) && !signal.aborted) {
              console.error('Erro ao carregar foto existente:', imageError);
              setFotoPreview(null);
            }
          }
        } else {
          setFotoPreview(null);
        }

        let addressData: AddressData = {};
        const fallbackAddresses = userData.addresses || userData.adresses;
        try {
          const resAddress = await api.get<AddressData[]>(`/api/user/${userId}/addresses`, {
            signal,
          });
          if (Array.isArray(resAddress.data) && resAddress.data.length > 0) {
            addressData = resAddress.data[0];
          } else if (Array.isArray(fallbackAddresses) && fallbackAddresses.length > 0) {
            addressData = fallbackAddresses[0];
          }
        } catch (e) {
          if (axios.isCancel(e)) return;
          if (Array.isArray(fallbackAddresses) && fallbackAddresses.length > 0) {
            addressData = fallbackAddresses[0];
          } else {
            console.warn('Endereço não encontrado');
          }
        }

        if (userData.userType === 'PROFESSIONAL') {
          const resCat = await api.get<CategoriaItem[]>('/api/category', { signal });
          if (!signal.aborted) {
            setCategoriasBanco(resCat.data || []);
          }
        }

        if (signal.aborted) return;

        let birthFormatted = '';
        if (userData.birthDate) {
          const parts = userData.birthDate.split(/[/-]/);
          if (parts.length === 3) {
            if (parts[0].length === 4) {
              birthFormatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
            } else {
              birthFormatted = userData.birthDate;
            }
          }
        }

        reset({
          name: userData.name || '',
          email: userData.email || '',
          phone: userData.phone || '',
          birthDate: birthFormatted,
          categoryId:
            userData.categories && userData.categories.length > 0
              ? String(userData.categories[0].id)
              : '',
          zipCode: addressData.zipCode || '',
          street: addressData.street || '',
          number: addressData.number || '',
          neighborhood: addressData.neighborhood || '',
          city: addressData.city || '',
          state: addressData.state || '',
          password: '',
        });
      } catch (error) {
        if (!axios.isCancel(error) && !signal.aborted) {
          console.error(error);
          Toast.show({ type: 'error', text1: 'Erro ao carregar dados do perfil' });
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [reset, navigation]
  );

  useEffect(() => {
    const controller = new AbortController();
    void carregarDados(controller.signal);
    return () => controller.abort();
  }, [carregarDados]);

  const selecionarFoto = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Toast.show({ type: 'error', text1: 'Permissão para acessar a galeria negada.' });
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets?.length > 0) {
      const asset = result.assets[0];
      setFotoPreview(asset.uri);
      setUploadingFoto(true);

      try {
        const userId = usuarioAtual?.id || (await getUserId());
        const formData = new FormData();
        formData.append('foto', {
          uri: asset.uri,
          name: asset.fileName || 'foto.jpg',
          type: asset.mimeType || 'image/jpeg',
        } as unknown as Blob);

        const res = await api.post<{ photo?: string }>(`/api/user/${userId}/photo`, formData, {
          headers: { 'Content-Type': undefined },
          transformRequest: (form) => form,
        });

        if (res.data?.photo && isMountedRef.current) {
          setPhotoName(res.data.photo);
          try {
            const imageResponse = await api.get<ArrayBuffer>(`/api/images/${res.data.photo}`, {
              responseType: 'arraybuffer',
            });
            if (isMountedRef.current) {
              const base64 = arrayBufferToBase64(imageResponse.data);
              const mimeType =
                (imageResponse.headers['content-type'] as string | undefined) || 'image/jpeg';
              setFotoPreview(`data:${mimeType};base64,${base64}`);
            }
          } catch (downloadError) {
            console.warn('Preview remoto falhou, mantendo local:', downloadError);
          }
        }

        Toast.show({ type: 'success', text1: 'Foto de perfil atualizada!' });
      } catch (error) {
        console.error('Erro ao fazer upload da foto:', error);
        Toast.show({ type: 'error', text1: 'Erro ao atualizar a foto de perfil.' });
        if (photoName && isMountedRef.current) {
          try {
            const imageResponse = await api.get<ArrayBuffer>(`/api/images/${photoName}`, {
              responseType: 'arraybuffer',
            });
            if (isMountedRef.current) {
              const base64 = arrayBufferToBase64(imageResponse.data);
              const mimeType =
                (imageResponse.headers['content-type'] as string | undefined) || 'image/jpeg';
              setFotoPreview(`data:${mimeType};base64,${base64}`);
            }
          } catch {
            if (isMountedRef.current) setFotoPreview(null);
          }
        } else if (isMountedRef.current) {
          setFotoPreview(null);
        }
      } finally {
        if (isMountedRef.current) {
          setUploadingFoto(false);
        }
      }
    }
  };

  const onSubmit = async (data: EditarPerfilForm) => {
    if (!data.password) {
      Toast.show({ type: 'error', text1: 'A senha atual é obrigatória.' });
      return;
    }

    setIsSubmitting(true);
    try {
      let userId: number | undefined;

      const storedUser = await AsyncStorage.getItem('@ConectaPro:user');
      if (storedUser && storedUser !== 'undefined') {
        const parsed = JSON.parse(storedUser) as StoredUser;
        userId = Number(parsed.id);
      }
      if (!userId) {
        const uid = await getUserId();
        userId = uid ? Number(uid) : undefined;
      }
      if (!userId) {
        Toast.show({ type: 'error', text1: 'Não foi possível identificar o usuário' });
        return;
      }

      const usuarioPayload = {
        name: data.name,
        email: data.email,
        password: data.password,
        birthDate: data.birthDate,
        phone: data.phone.replace(/\D/g, ''),
        userType: userType,
        registryId: registryId,
        photo: photoName || null,
        categoriesIds:
          userType === 'PROFESSIONAL' && data.categoryId
            ? [Number(data.categoryId)]
            : [],
        address: {
          street: data.street,
          number: data.number,
          neighborhood: data.neighborhood,
          city: data.city,
          state: data.state,
          zipCode: data.zipCode.replace(/\D/g, ''),
        },
      };

      await api.put(`/api/user/${userId}`, usuarioPayload);

      if (storedUser && storedUser !== 'undefined') {
        const parsed = JSON.parse(storedUser) as StoredUser;
        if (data.name !== parsed.name) {
          const newStorage: StoredUser = { ...parsed, name: data.name };
          await AsyncStorage.setItem('@ConectaPro:user', JSON.stringify(newStorage));
        }
      }

      Toast.show({ type: 'success', text1: 'Perfil atualizado com sucesso!' });
      navigation.goBack();
    } catch (error: unknown) {
      const axiosErr = error as AxiosError<{ message?: string }>;
      const msg = axiosErr.response?.data?.message || 'Erro ao atualizar';
      Toast.show({ type: 'error', text1: msg });
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (Platform.OS === 'android') {
      setShowDatePicker(false);
    }
    if (event.type === 'dismissed') {
      setShowDatePicker(false);
      return;
    }
    if (selectedDate && !Number.isNaN(selectedDate.getTime())) {
      const dia = String(selectedDate.getDate()).padStart(2, '0');
      const mes = String(selectedDate.getMonth() + 1).padStart(2, '0');
      const ano = selectedDate.getFullYear();
      setValue('birthDate', `${dia}/${mes}/${ano}`, { shouldValidate: true });
    }
  };

  const renderCategoryPicker = () => (
    <Modal
      visible={showCategoryModal}
      transparent
      animationType="slide"
      onRequestClose={() => setShowCategoryModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
          <Text style={styles.modalTitle}>Selecione a especialidade</Text>
          <FlatList
            data={categoriasBanco}
            keyExtractor={(item) => String(item.id)}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.categoryItem}
                onPress={() => {
                  setValue('categoryId', String(item.id));
                  setShowCategoryModal(false);
                }}
              >
                <Text style={styles.categoryText}>{item.name}</Text>
              </TouchableOpacity>
            )}
          />
          <TouchableOpacity
            style={styles.closeModalBtn}
            onPress={() => setShowCategoryModal(false)}
          >
            <Text style={{ color: '#007bff', fontWeight: '600' }}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#007bff" />
        <Text style={{ marginTop: 10, color: '#64748b' }}>Carregando seus dados...</Text>
      </View>
    );
  }

  const inicialNome = usuarioAtual?.name ? usuarioAtual.name.charAt(0).toUpperCase() : '?';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={[
          styles.page,
          { paddingBottom: Math.max(insets.bottom + 24, 40) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.wrapper}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={styles.voltar}>← Voltar</Text>
          </TouchableOpacity>

          <View style={styles.card}>
            <View style={styles.avatarWrapper}>
              <TouchableOpacity
                onPress={selecionarFoto}
                style={styles.avatarTouchable}
                activeOpacity={0.8}
              >
                {fotoPreview ? (
                  <Image source={{ uri: fotoPreview }} style={styles.avatarImage} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarPlaceholderText}>{inicialNome}</Text>
                  </View>
                )}
                <View style={styles.avatarOverlay}>
                  {uploadingFoto ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons name="camera" size={18} color="#fff" />
                  )}
                </View>
              </TouchableOpacity>
            </View>

            <Text style={styles.title}>Editar Perfil</Text>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Dados Pessoais</Text>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Nome Completo</Text>
                <Controller
                  control={control}
                  rules={{ required: 'Nome obrigatório' }}
                  name="name"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={styles.input}
                      onChangeText={onChange}
                      value={value}
                      placeholder="Nome completo"
                    />
                  )}
                />
                {errors.name && <Text style={styles.errorText}>{errors.name.message}</Text>}
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>E-mail</Text>
                <Controller
                  control={control}
                  rules={{ required: 'E-mail obrigatório' }}
                  name="email"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={styles.input}
                      onChangeText={onChange}
                      value={value}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      placeholder="email@exemplo.com"
                    />
                  )}
                />
                {errors.email && <Text style={styles.errorText}>{errors.email.message}</Text>}
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Telefone / WhatsApp</Text>
                <Controller
                  control={control}
                  rules={{ required: 'Telefone obrigatório' }}
                  name="phone"
                  render={({ field: { onChange, value } }) => (
                    <MaskInput
                      style={styles.input}
                      value={value}
                      onChangeText={(masked) => onChange(masked)}
                      mask={TELEFONE_MASK}
                      placeholder="(00) 00000-0000"
                      keyboardType="phone-pad"
                    />
                  )}
                />
                {errors.phone && <Text style={styles.errorText}>{errors.phone.message}</Text>}
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Data de Nascimento</Text>
                <TouchableOpacity onPress={() => setShowDatePicker(true)}>
                  <Controller
                    control={control}
                    rules={{ required: 'Data de nascimento obrigatória' }}
                    name="birthDate"
                    render={({ field: { value } }) => (
                      <View style={styles.dateInput}>
                        <Text style={{ color: value ? '#334155' : '#94a3b8', fontSize: 15 }}>
                          {value || 'dd/mm/aaaa'}
                        </Text>
                        <Ionicons name="calendar" size={18} color="#64748b" />
                      </View>
                    )}
                  />
                </TouchableOpacity>
                {showDatePicker && (
                  <View>
                    <CleanDateTimePicker
                      value={parseBirthDate(watch('birthDate'))}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                      onChange={handleDateChange}
                      maximumDate={new Date()}
                      locale="pt-BR"
                    />
                    {Platform.OS === 'ios' && (
                      <TouchableOpacity
                        style={{ alignSelf: 'flex-end', paddingVertical: 6, paddingHorizontal: 10 }}
                        onPress={() => setShowDatePicker(false)}
                      >
                        <Text style={{ color: '#007bff', fontWeight: '600', fontSize: 13 }}>
                          Concluir
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {errors.birthDate && (
                  <Text style={styles.errorText}>{errors.birthDate.message}</Text>
                )}
              </View>

              {userType === 'PROFESSIONAL' && (
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Especialidade</Text>
                  <TouchableOpacity
                    style={styles.input}
                    onPress={() => setShowCategoryModal(true)}
                  >
                    <Controller
                      control={control}
                      name="categoryId"
                      render={({ field: { value } }) => (
                        <Text style={{ color: value ? '#334155' : '#94a3b8', fontSize: 15 }}>
                          {value
                            ? categoriasBanco.find((c) => String(c.id) === value)?.name ||
                            'Selecione...'
                            : 'Selecione...'}
                        </Text>
                      )}
                    />
                  </TouchableOpacity>
                </View>
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Endereço</Text>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>CEP</Text>
                <Controller
                  control={control}
                  name="zipCode"
                  render={({ field: { onChange, value } }) => (
                    <MaskInput
                      style={styles.input}
                      value={value}
                      onChangeText={(masked) => onChange(masked)}
                      mask={CEP_MASK}
                      placeholder="00000-000"
                      keyboardType="numeric"
                      onBlur={() => buscarEnderecoPorCep(value)}
                    />
                  )}
                />
              </View>

              <View style={styles.row}>
                <View style={[styles.inputGroup, { flex: 3 }]}>
                  <Text style={styles.label}>Rua</Text>
                  <Controller
                    control={control}
                    rules={{ required: 'Rua obrigatória' }}
                    name="street"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        onChangeText={onChange}
                        value={value}
                        placeholder="Rua"
                      />
                    )}
                  />
                  {errors.street && <Text style={styles.errorText}>{errors.street.message}</Text>}
                </View>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.label}>Número</Text>
                  <Controller
                    control={control}
                    name="number"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        onChangeText={onChange}
                        value={value}
                        placeholder="Nº"
                        keyboardType="numeric"
                      />
                    )}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Bairro</Text>
                <Controller
                  control={control}
                  rules={{ required: 'Bairro obrigatório' }}
                  name="neighborhood"
                  render={({ field: { onChange, value } }) => (
                    <TextInput
                      style={styles.input}
                      onChangeText={onChange}
                      value={value}
                      placeholder="Bairro"
                    />
                  )}
                />
                {errors.neighborhood && (
                  <Text style={styles.errorText}>{errors.neighborhood.message}</Text>
                )}
              </View>

              <View style={styles.row}>
                <View style={[styles.inputGroup, { flex: 3 }]}>
                  <Text style={styles.label}>Cidade</Text>
                  <Controller
                    control={control}
                    rules={{ required: 'Cidade obrigatória' }}
                    name="city"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        onChangeText={onChange}
                        value={value}
                        placeholder="Cidade"
                      />
                    )}
                  />
                  {errors.city && <Text style={styles.errorText}>{errors.city.message}</Text>}
                </View>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.label}>Estado (UF)</Text>
                  <Controller
                    control={control}
                    rules={{ required: 'UF obrigatória', maxLength: 2 }}
                    name="state"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        onChangeText={onChange}
                        value={value}
                        placeholder="UF"
                        maxLength={2}
                      />
                    )}
                  />
                  {errors.state && <Text style={styles.errorText}>{errors.state.message}</Text>}
                </View>
              </View>
            </View>

            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: '#dc2626' }]}>
                Confirme sua senha para salvar
              </Text>
              <View style={styles.inputGroup}>
                <View style={styles.passwordWrapper}>
                  <Controller
                    control={control}
                    rules={{
                      required: 'Senha é obrigatória',
                      minLength: { value: 6, message: 'Mínimo 6 dígitos' },
                    }}
                    name="password"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={[styles.input, styles.passwordInput]}
                        placeholder="••••••"
                        secureTextEntry={!mostrarSenha}
                        value={value}
                        onChangeText={onChange}
                      />
                    )}
                  />
                  <TouchableOpacity
                    style={styles.eyeButton}
                    onPress={() => setMostrarSenha((prev) => !prev)}
                  >
                    <Ionicons
                      name={mostrarSenha ? 'eye-off' : 'eye'}
                      size={20}
                      color="#64748b"
                    />
                  </TouchableOpacity>
                </View>
                {errors.password && (
                  <Text style={styles.errorText}>{errors.password.message}</Text>
                )}
              </View>
            </View>

            <View style={styles.formActions}>
              <TouchableOpacity
                style={styles.btnCancel}
                onPress={() => navigation.goBack()}
                disabled={isSubmitting}
              >
                <Text style={{ color: '#666' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnSubmit, isSubmitting && { opacity: 0.7 }]}
                onPress={() => {
                  void handleSubmit(onSubmit)();
                }}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.btnSubmitText}>Salvar Alterações</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {renderCategoryPicker()}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  page: {
    backgroundColor: '#f8fafc',
    flexGrow: 1,
    paddingBottom: 40,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  wrapper: {
    padding: 20,
  },
  voltar: {
    color: '#007bff',
    marginBottom: 15,
    fontSize: 16,
    fontWeight: '500',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  avatarWrapper: {
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarTouchable: {
    position: 'relative',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  avatarImage: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 3,
    borderColor: '#e2e8f0',
  },
  avatarPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#3b82f6',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#e2e8f0',
  },
  avatarPlaceholderText: {
    fontSize: 36,
    fontWeight: '700',
    color: '#fff',
  },
  avatarOverlay: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 24,
  },
  section: {
    marginBottom: 28,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#edf2f7',
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 14 : 10,
    fontSize: 15,
    color: '#334155',
    backgroundColor: '#ffffff',
  },
  passwordWrapper: {
    position: 'relative',
  },
  passwordInput: {
    paddingRight: 44,
  },
  eyeButton: {
    position: 'absolute',
    right: 14,
    top: 14,
  },
  dateInput: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 12,
  },
  btnCancel: {
    flex: 1,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSubmit: {
    flex: 1,
    backgroundColor: '#0066ff',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSubmitText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 15,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 12,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    maxHeight: '60%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
  },
  categoryItem: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  categoryText: {
    fontSize: 15,
    color: '#334155',
  },
  closeModalBtn: {
    marginTop: 16,
    alignSelf: 'center',
  },
});

export default EditarPerfil;
